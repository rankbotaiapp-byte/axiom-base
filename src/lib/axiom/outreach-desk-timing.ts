/** Step timings for /api/master/outreach-desk (no secrets in output). */
export type DeskStepTiming = {
  step: string;
  ms: number;
};

export function createDeskTiming(): {
  mark(step: string): void;
  finish(): { steps: DeskStepTiming[]; totalMs: number };
  serverTimingHeader(): string;
} {
  const steps: DeskStepTiming[] = [];
  const started = performance.now();
  let last = started;

  return {
    mark(step: string) {
      const now = performance.now();
      steps.push({ step, ms: Math.round(now - last) });
      last = now;
    },
    finish() {
      return { steps, totalMs: Math.round(performance.now() - started) };
    },
    serverTimingHeader() {
      const totalMs = Math.round(performance.now() - started);
      const parts = steps.map((row) => `${row.step};dur=${row.ms}`);
      parts.push(`total;dur=${totalMs}`);
      return parts.join(", ");
    },
  };
}