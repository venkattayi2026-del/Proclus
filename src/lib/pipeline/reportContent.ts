/** Shape of `report.content` (requirements §52's section list, as structured data). */
export interface ReportContent {
  reportScope: {
    entities: string[];
    categories: string[];
    dateRangeStart: string | null;
    dateRangeEnd: string | null;
    geography: string | null;
    question: string | null;
  };
  executiveSummary: string;
  criticalDevelopments: Array<{
    id: string;
    headline: string;
    whyItMatters: string | null;
    summary: string;
  }>;
  majorFindings: Array<{
    id: string;
    headline: string;
    entity: string | null;
    category: string | null;
    importance: string | null;
    confidence: string | null;
    verification: string;
    summary: string;
  }>;
  competitorUpdates: Array<{ entity: string; findings: string[] }>;
  crossCompetitorTrends: string[];
  threatsAndOpportunities: Array<{
    type: "threat" | "opportunity" | "neutral";
    description: string;
    relatedFindingHeadlines: string[];
  }>;
  recommendedFollowUpQuestions: string[];
  sourceList: Array<{ title: string; url: string; tier: string | null }>;
  methodologyNotes: {
    sourcesSearched: number;
    documentsProcessed: number;
    findingsProduced: number;
    duplicatesRemoved: number;
  };
}
