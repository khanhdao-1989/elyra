/*
 * REPORT · what the client receives.
 * This renders the analysis findings into a concise Markdown report.
 * The format is:
 *   1. Verdict – a short headline summarizing performance.
 *   2. Key numbers – bullet points with the profit/loss figures.
 *   3. Evidence – each bullet must have a matching evidence entry.
 */
export type Findings = {
  title: string; // verdict headline
  points: string[]; // key numbers or statements
  evidence: string[]; // URLs or citations matching each point, same order as points
  data?: unknown; // optional raw data for debugging (not shown in report)
};

/** Render a Findings object as Markdown.
 * The first line is a level‑2 heading with the verdict.
 * Then a blank line, then bullet points for each number/statement.
 * Each bullet is followed by its evidence on the next line, indented for clarity.
 * After another blank line we list any remaining evidence items that are not tied to a point.
 */
export function render(f: Findings): string {
  // Ensure we have evidence for every point; otherwise the report would be vague.
  if (f.evidence.length < f.points.length) {
    throw new Error('Insufficient evidence: each point must have a matching evidence entry');
  }

  const verdict = `## ${f.title}`;
  const pointsWithEvidence = f.points.map((p, i) => {
    const ev = f.evidence[i];
    // Show the point and its evidence directly underneath, indented.
    return `- ${p}\n  - Evidence: ${ev}`;
  }).join("\n");

  // Any extra evidence that does not correspond to a point (optional).
  const extraEvidence = f.evidence.slice(f.points.length);
  const extraSection = extraEvidence.length
    ? "\n**Additional Evidence:**\n" + extraEvidence.map(e => `- ${e}`).join("\n")
    : "";

  return [verdict, "", pointsWithEvidence, extraSection].filter(Boolean).join("\n");
}
