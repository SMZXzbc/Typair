// Short confirmations never own navigation or delay a business operation.
// Every replacement invalidates the previous timeout, including a callback
// already queued by the UI runtime when a page disappears.
@Observed
export class TransientFeedback {
  text: string = '';
  private sequence: number = 0;
  private timer: number = -1;
  show(text: string, duration: number = 1100): void {
    this.clear(); this.text = text;
    const sequence = this.sequence;
    this.timer = setTimeout(() => { if (sequence === this.sequence) { this.text = ''; this.timer = -1; } }, duration);
  }
  clear(): void {
    ++this.sequence;
    if (this.timer >= 0) { clearTimeout(this.timer); this.timer = -1; }
    this.text = '';
  }
}
