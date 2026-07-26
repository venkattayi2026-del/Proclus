"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { auth, signIn } from "@/auth";
import { requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { actionItems, auditLog } from "@/lib/db/schema";
import { getGoogleClient } from "@/lib/google/client";
import { sendGmailMessage } from "@/lib/google/gmail";
import { createCalendarEvent } from "@/lib/google/calendar";

export async function connectGoogleAction(formData: FormData) {
  const redirectTo = String(formData.get("redirectTo") ?? "/");
  await signIn("google", { redirectTo });
}

export async function sendEmailActionItemAction(formData: FormData) {
  const session = await auth();
  requirePermission(session, "distribution.authorize");
  const userId = session!.user.id;

  const actionItemId = String(formData.get("actionItemId") ?? "");
  const runId = String(formData.get("runId") ?? "");
  const to = String(formData.get("to") ?? "").trim();
  const subject = String(formData.get("subject") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();

  const item = await db.query.actionItems.findFirst({ where: eq(actionItems.id, actionItemId) });
  if (!item || !to || !subject || !body) return;

  const client = await getGoogleClient(userId);
  if (!client || !client.hasGmailScope) {
    await db
      .update(actionItems)
      .set({ status: "failed", errorMessage: "Google account not connected with Gmail permission." })
      .where(eq(actionItems.id, actionItemId));
    revalidatePath(`/research/${runId}`);
    return;
  }

  try {
    await sendGmailMessage(client.auth, { to, subject, body });
    await db
      .update(actionItems)
      .set({
        status: "sent",
        payload: { to, subject, body },
        approvedBy: userId,
        approvedAt: new Date(),
        sentAt: new Date(),
        errorMessage: null,
      })
      .where(eq(actionItems.id, actionItemId));

    await db.insert(auditLog).values({
      actorUserId: userId,
      actorType: "human",
      action: "action_item.send_email",
      entityType: "action_item",
      entityId: actionItemId,
      afterValue: { to, subject },
    });
  } catch (err) {
    await db
      .update(actionItems)
      .set({ status: "failed", errorMessage: err instanceof Error ? err.message : String(err) })
      .where(eq(actionItems.id, actionItemId));
  }

  revalidatePath(`/research/${runId}`);
}

export async function createCalendarActionItemAction(formData: FormData) {
  const session = await auth();
  requirePermission(session, "distribution.authorize");
  const userId = session!.user.id;

  const actionItemId = String(formData.get("actionItemId") ?? "");
  const runId = String(formData.get("runId") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const startTime = String(formData.get("startTime") ?? "");
  const endTime = String(formData.get("endTime") ?? "");

  const item = await db.query.actionItems.findFirst({ where: eq(actionItems.id, actionItemId) });
  if (!item || !title || !startTime || !endTime) return;

  const client = await getGoogleClient(userId);
  if (!client || !client.hasCalendarScope) {
    await db
      .update(actionItems)
      .set({ status: "failed", errorMessage: "Google account not connected with Calendar permission." })
      .where(eq(actionItems.id, actionItemId));
    revalidatePath(`/research/${runId}`);
    return;
  }

  try {
    await createCalendarEvent(client.auth, {
      title,
      description,
      startTime: new Date(startTime).toISOString(),
      endTime: new Date(endTime).toISOString(),
    });
    await db
      .update(actionItems)
      .set({
        status: "sent",
        payload: { title, description, startTime, endTime },
        approvedBy: userId,
        approvedAt: new Date(),
        sentAt: new Date(),
        errorMessage: null,
      })
      .where(eq(actionItems.id, actionItemId));

    await db.insert(auditLog).values({
      actorUserId: userId,
      actorType: "human",
      action: "action_item.create_calendar_event",
      entityType: "action_item",
      entityId: actionItemId,
      afterValue: { title, startTime, endTime },
    });
  } catch (err) {
    await db
      .update(actionItems)
      .set({ status: "failed", errorMessage: err instanceof Error ? err.message : String(err) })
      .where(eq(actionItems.id, actionItemId));
  }

  revalidatePath(`/research/${runId}`);
}
