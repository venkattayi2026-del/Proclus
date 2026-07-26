"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { hashPassword } from "@/lib/auth/password";
import { isEmailDomainAllowed } from "@/lib/auth/emailDomainPolicy";

export async function registerAction(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "")
    .toLowerCase()
    .trim();
  const password = String(formData.get("password") ?? "");

  if (!email || password.length < 8) {
    redirect("/register?error=invalid");
  }

  if (!isEmailDomainAllowed(email)) {
    redirect("/register?error=domain_not_allowed");
  }

  const existing = await db.query.users.findFirst({ where: eq(users.email, email) });
  if (existing) {
    redirect("/register?error=exists");
  }

  const hashed = await hashPassword(password);
  await db.insert(users).values({ name: name || null, email, password: hashed });

  redirect("/login?registered=1");
}
