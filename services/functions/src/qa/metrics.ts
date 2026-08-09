/** Metrics + findings collection for the QA simulation. */

export interface Finding {
  id: string;
  title: string;
  /** How many times this condition failed / occurred. */
  count: number;
  samples: string[];
}

export class QaRun {
  readonly startedAt = Date.now();
  private phases: { name: string; ms: number }[] = [];
  private phaseStart = Date.now();
  readonly counters = new Map<string, number>();
  readonly findings = new Map<string, Finding>();
  private peakHeapMb = 0;
  private memTimer?: NodeJS.Timeout;

  startMemorySampling(): void {
    this.memTimer = setInterval(() => {
      const mb = process.memoryUsage().heapUsed / (1024 * 1024);
      if (mb > this.peakHeapMb) this.peakHeapMb = mb;
    }, 1000);
    this.memTimer.unref();
  }

  stopMemorySampling(): void {
    if (this.memTimer) clearInterval(this.memTimer);
  }

  beginPhase(name: string): void {
    this.phaseStart = Date.now();
    // eslint-disable-next-line no-console
    console.log(`\n=== PHASE: ${name} ===`);
  }

  endPhase(name: string): void {
    const ms = Date.now() - this.phaseStart;
    this.phases.push({ name, ms });
    // eslint-disable-next-line no-console
    console.log(`=== PHASE DONE: ${name} (${(ms / 1000).toFixed(1)}s) ===`);
  }

  add(counter: string, n = 1): void {
    this.counters.set(counter, (this.counters.get(counter) ?? 0) + n);
  }

  /**
   * Soft assertion: when `ok` is false, record a finding instead of aborting
   * the run — the report ranks them afterwards.
   */
  check(id: string, title: string, ok: boolean, sample?: string): boolean {
    if (ok) return true;
    const f = this.findings.get(id) ?? { id, title, count: 0, samples: [] };
    f.count += 1;
    if (sample && f.samples.length < 8) f.samples.push(sample);
    this.findings.set(id, f);
    return false;
  }

  /** Record an observation that is a finding by definition (count events). */
  observe(id: string, title: string, sample?: string): void {
    this.check(id, title, false, sample);
  }

  summary(): Record<string, unknown> {
    return {
      startedAt: new Date(this.startedAt).toISOString(),
      totalMs: Date.now() - this.startedAt,
      peakHeapMb: Math.round(this.peakHeapMb),
      phases: this.phases,
      counters: Object.fromEntries([...this.counters.entries()].sort()),
      findings: [...this.findings.values()].sort((a, b) => b.count - a.count),
    };
  }
}
