export type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

const owners = new Map<string, ContentAutosave<unknown>>();

// One writer per editor: a slow response must never overtake newer typing.
export class ContentAutosave<T> {
  private pending: { value: T; serialized: string } | null = null;
  private running: Promise<boolean> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private last = '';
  private disposed = false;
  private backupAvailable = true;

  constructor(
    private key: string,
    private save: (value: T) => Promise<void>,
    private storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
    private report: (status: SaveStatus, backupAvailable: boolean) => void,
  ) {}

  restore(value: T): T {
    owners.set(this.key, this as ContentAutosave<unknown>);
    this.last = JSON.stringify(value);
    try {
      const draft = this.storage.getItem(this.key);
      if (draft) {
        const recovered = JSON.parse(draft) as T;
        if (JSON.stringify(recovered) === this.last) {
          this.storage.removeItem(this.key);
          return value;
        }
        this.change(recovered);
        return recovered;
      }
    } catch { this.backupAvailable = false; }
    return value;
  }

  change(value: T) {
    const serialized = JSON.stringify(value);
    if (serialized === (this.pending?.serialized ?? this.last)) return;
    this.pending = { value, serialized };
    try { this.storage.setItem(this.key, serialized); this.backupAvailable = true; }
    catch { this.backupAvailable = false; }
    this.report('pending', this.backupAvailable);
    // Bounded delay also saves during continuous typing.
    if (!this.timer) this.timer = setTimeout(() => { void this.flush(); }, 300);
  }

  flush(): Promise<boolean> {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.running) return this.running;
    this.running = this.drain().finally(() => { this.running = null; });
    return this.running;
  }

  private async drain(): Promise<boolean> {
    while (this.pending) {
      // A reopened editor has recovered this draft and owns subsequent writes.
      if (owners.get(this.key) !== this) return false;
      const snapshot = this.pending;
      this.report('saving', this.backupAvailable);
      try {
        await this.save(snapshot.value);
        this.last = snapshot.serialized;
        if (this.pending === snapshot) {
          this.pending = null;
          try {
            if (this.storage.getItem(this.key) === snapshot.serialized) this.storage.removeItem(this.key);
          } catch { /* Database save succeeded; retaining a draft is safe. */ }
        }
      } catch {
        this.report('error', this.backupAvailable);
        if (!this.disposed) this.timer = setTimeout(() => { void this.flush(); }, 3000);
        return false;
      }
    }
    this.report('saved', this.backupAvailable);
    return true;
  }

  hasPending() { return this.pending !== null; }

  activate() { this.disposed = false; }

  dispose() {
    this.disposed = true;
    void this.flush();
  }
}
