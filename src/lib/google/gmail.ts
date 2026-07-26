import { google } from "googleapis";
import type { GoogleAuthClient } from "./client";

export interface SendEmailInput {
  to: string;
  subject: string;
  body: string;
}

/** Sends via the gmail.send scope only -- this app never requests read access
 * to a user's mailbox, per the least-privilege decision in process.md. */
export async function sendGmailMessage(auth: GoogleAuthClient, input: SendEmailInput) {
  const gmail = google.gmail({ version: "v1", auth });
  const message = [
    `To: ${input.to}`,
    `Subject: ${input.subject}`,
    "Content-Type: text/plain; charset=utf-8",
    "",
    input.body,
  ].join("\r\n");

  const raw = Buffer.from(message).toString("base64url");
  await gmail.users.messages.send({ userId: "me", requestBody: { raw } });
}
