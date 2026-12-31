export type GlobalVoiceTarget = 'ticket' | 'sales' | 'quotation' | 'expense' | 'purchase';

export interface QueuedGlobalVoiceCommand {
  id: number;
  target: GlobalVoiceTarget;
  payload: unknown;
}

const EVENT_NAME = 'mtc:global-voice-command';
const pendingByTarget = new Map<GlobalVoiceTarget, QueuedGlobalVoiceCommand>();
let seq = 1;

/**
 * Enqueues a voice action for a target screen and notifies any mounted listener immediately.
 * If the target screen is lazy-loaded or unmounted, it will consume the command right on mount.
 */
export function dispatchGlobalVoiceCommand(target: GlobalVoiceTarget, payload: unknown): void {
  const cmd: QueuedGlobalVoiceCommand = {
    id: seq++,
    target,
    payload,
  };
  pendingByTarget.set(target, cmd);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<QueuedGlobalVoiceCommand>(EVENT_NAME, { detail: cmd }));
  }
}

export function hasPendingGlobalVoiceCommand(target: GlobalVoiceTarget): boolean {
  return pendingByTarget.has(target);
}

/**
 * Consumes (removes and returns) the pending command for a target screen if present.
 */
export function consumeGlobalVoiceCommand(target: GlobalVoiceTarget): unknown | undefined {
  const existing = pendingByTarget.get(target);
  if (!existing) return undefined;
  pendingByTarget.delete(target);
  return existing.payload;
}

/**
 * Subscribes a screen to consume global voice commands for `target`.
 * Also immediately checks and consumes any command queued prior to mount.
 */
export function subscribeGlobalVoiceCommand(
  target: GlobalVoiceTarget,
  handler: (payload: unknown) => void | Promise<void>,
): () => void {
  const pending = consumeGlobalVoiceCommand(target);
  if (pending !== undefined) {
    queueMicrotask(() => {
      void handler(pending);
    });
  }

  const listener = (ev: Event) => {
    const custom = ev as CustomEvent<QueuedGlobalVoiceCommand>;
    if (!custom.detail || custom.detail.target !== target) return;
    const consumed = consumeGlobalVoiceCommand(target);
    if (consumed !== undefined) {
      void handler(consumed);
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(EVENT_NAME, listener);
  }
  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(EVENT_NAME, listener);
    }
  };
}

/**
 * Passive observer (does NOT consume the command) so wrapper containers like InvoicesPanel
 * can switch sub-views (e.g. list -> sahl editor) before the inner screen consumes the payload.
 */
export function observeGlobalVoiceTarget(
  target: GlobalVoiceTarget,
  onDetect: () => void,
): () => void {
  if (pendingByTarget.has(target)) {
    queueMicrotask(onDetect);
  }
  const listener = (ev: Event) => {
    const custom = ev as CustomEvent<QueuedGlobalVoiceCommand>;
    if (custom.detail?.target === target) {
      onDetect();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener(EVENT_NAME, listener);
  }
  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(EVENT_NAME, listener);
    }
  };
}
