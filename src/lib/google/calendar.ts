import { google } from "googleapis";
import type { GoogleAuthClient } from "./client";

export interface CreateCalendarEventInput {
  title: string;
  description?: string;
  startTime: string; // ISO 8601
  endTime: string; // ISO 8601
}

/** Creates via the calendar.events scope only -- not full calendar read/write. */
export async function createCalendarEvent(auth: GoogleAuthClient, input: CreateCalendarEventInput) {
  const calendar = google.calendar({ version: "v3", auth });
  const res = await calendar.events.insert({
    calendarId: "primary",
    requestBody: {
      summary: input.title,
      description: input.description,
      start: { dateTime: input.startTime },
      end: { dateTime: input.endTime },
    },
  });
  return res.data;
}
