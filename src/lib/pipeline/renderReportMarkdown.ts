import type { ReportContent } from "./reportContent";

/**
 * Partial coverage of FR-103 (export to PDF/Word/email-ready text/structured
 * data): this renders a clean Markdown document, which doubles as
 * email-ready text and a structured-data export (renders correctly wherever
 * Markdown is accepted -- email clients that render it, Slack, docs tools).
 * Real PDF/DOCX generation is deferred -- see the traceability doc. The
 * report page's print stylesheet covers the PDF case via the browser's own
 * "print to PDF," which needs no new dependency.
 */
export function renderReportMarkdown(
  title: string,
  status: string,
  content: ReportContent
): string {
  const lines: string[] = [];
  lines.push(`# ${title}`, "", `_Status: ${status}_`, "");

  lines.push("## Scope", "");
  lines.push(`- Competitors: ${content.reportScope.entities.join(", ") || "(none)"}`);
  lines.push(`- Topics: ${content.reportScope.categories.join(", ") || "(all)"}`);
  if (content.reportScope.dateRangeStart || content.reportScope.dateRangeEnd) {
    lines.push(
      `- Date range: ${content.reportScope.dateRangeStart ?? "any"} to ${content.reportScope.dateRangeEnd ?? "any"}`
    );
  }
  if (content.reportScope.question) lines.push(`- Research question: ${content.reportScope.question}`);
  lines.push("");

  lines.push("## Executive summary", "", content.executiveSummary, "");

  if (content.criticalDevelopments.length > 0) {
    lines.push("## Critical developments", "");
    for (const d of content.criticalDevelopments) {
      lines.push(`### ${d.headline}`, "", d.summary);
      if (d.whyItMatters) lines.push("", `**Why it matters:** ${d.whyItMatters}`);
      lines.push("");
    }
  }

  if (content.majorFindings.length > 0) {
    lines.push("## Major findings", "");
    for (const f of content.majorFindings) {
      lines.push(
        `- **${f.headline}** (${f.entity ?? "Unknown"}, ${f.category ?? "Uncategorized"}, ${f.importance ?? "unrated"}, ${f.verification}): ${f.summary}`
      );
    }
    lines.push("");
  }

  if (content.crossCompetitorTrends.length > 0) {
    lines.push("## Cross-competitor trends", "");
    for (const t of content.crossCompetitorTrends) lines.push(`- ${t}`);
    lines.push("");
  }

  if (content.threatsAndOpportunities.length > 0) {
    lines.push("## Threats and opportunities", "");
    for (const t of content.threatsAndOpportunities) lines.push(`- **[${t.type}]** ${t.description}`);
    lines.push("");
  }

  if (content.recommendedFollowUpQuestions.length > 0) {
    lines.push("## Recommended follow-up questions", "");
    for (const q of content.recommendedFollowUpQuestions) lines.push(`- ${q}`);
    lines.push("");
  }

  lines.push("## Sources", "");
  for (const s of content.sourceList) lines.push(`- [${s.title}](${s.url}) (${s.tier ?? "unclassified"})`);
  lines.push("");

  lines.push("## Methodology", "");
  lines.push(`- Sources searched: ${content.methodologyNotes.sourcesSearched}`);
  lines.push(`- Documents processed: ${content.methodologyNotes.documentsProcessed}`);
  lines.push(`- Findings produced: ${content.methodologyNotes.findingsProduced}`);
  lines.push(`- Duplicates removed: ${content.methodologyNotes.duplicatesRemoved}`);

  return lines.join("\n");
}
