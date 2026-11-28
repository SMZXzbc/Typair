// One clock per application process. Page renders, navigation, and foreground
// changes can resume this clock, but can never start the launch sequence again.
@Observed
export class StartupState {
  visible: boolean = true;
  elapsed: number = 0;
  ready: boolean = false;
  initializing: boolean = false;
  error: string = '';
  reducedMotion: boolean = false;
  private started: boolean = false;
  private startedAt: number = 0;
  private timer: number = -1;
  private foreground: boolean = true;

  start(reducedMotion: boolean = this.reducedMotion): void {
    this.reducedMotion = reducedMotion;
    if (!this.started) {
      this.started = true;
      this.startedAt = Date.now();
    }
    this.resume();
  }

  // Recalculate from wall time after background suspension; do not replay the
  // missing frames or replay the brand sequence when the user returns.
  advance(now: number): void {
    if (!this.started || !this.visible) { return; }
    this.elapsed = Math.min(this.duration(), Math.max(0, now - this.startedAt));
    if (this.elapsed >= this.duration()) { this.visible = false; this.suspend(); }
  }

  setReducedMotion(value: boolean): void {
    this.reducedMotion = value;
    // The setting may arrive with local preferences while initialization runs.
    // It changes the existing deadline without starting another launch.
    this.advance(Date.now());
  }

  duration(): number { return this.reducedMotion ? 600 : 3920; }

  private clamp(value: number): number { return Math.min(1, Math.max(0, value)); }
  private smooth(value: number): number {
    const progress = this.clamp(value);
    return progress * progress * (3 - 2 * progress);
  }

  setForeground(value: boolean): void {
    this.foreground = value;
    if (value) { this.resume(); } else { this.suspend(); }
  }

  private resume(): void {
    if (!this.started || !this.foreground || !this.visible) { return; }
    this.advance(Date.now());
    if (this.visible && this.timer < 0) {
      this.timer = setInterval(() => { this.advance(Date.now()); }, 16);
    }
  }

  suspend(): void {
    if (this.timer >= 0) { clearInterval(this.timer); this.timer = -1; }
  }

  // Values are in the approved 140vp preview coordinate system. The view
  // scales these translations with the responsive icon, preserving proportions.
  separation(): number {
    return this.reducedMotion ? 0 : 15 * this.smooth((this.elapsed - 2000) / 800);
  }

  quotePulse(secondQuote: boolean): number {
    if (this.reducedMotion) { return 0; }
    const time = this.elapsed - (secondQuote ? 700 : 100);
    if (time < 0 || time > 620) { return 0; }
    return 4.8 * Math.pow(Math.sin(Math.PI * time / 620), 2);
  }

  wordmarkTravel(): number { return this.reducedMotion ? 0 : this.smooth((this.elapsed - 2800) / 860); }
  iconOpacity(): number { return this.reducedMotion ? 1 : 1 - this.smooth((this.elapsed - 2800) / 360); }
  revealing(): boolean { return this.elapsed >= (this.reducedMotion ? 450 : 3660); }
  overlayOpacity(): number {
    return 1 - this.smooth((this.elapsed - (this.reducedMotion ? 450 : 3660)) /
      (this.reducedMotion ? 150 : 260));
  }
}

export const startup: StartupState = new StartupState();
