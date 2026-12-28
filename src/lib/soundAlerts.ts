const STORAGE_ENABLED_KEY = 'mtc_sound_alerts_enabled';
const STORAGE_THEME_KEY = 'mtc_sound_alert_theme';

export type AlertSoundTheme = 'chime' | 'bell' | 'digital' | 'crystal' | 'loud';

export const ALERT_SOUND_LABELS: Record<AlertSoundTheme, { ar: string; en: string }> = {
  chime: { ar: 'رنين كلاسيكي هادئ', en: 'Classic Chime' },
  bell: { ar: 'جرس استقبال ناعم', en: 'Reception Bell' },
  digital: { ar: 'تنبيه رقمي سريع', en: 'Digital Pulse' },
  crystal: { ar: 'نغمة كريستال عذبة', en: 'Crystal Tone' },
  loud: { ar: 'رنين واضح ومرتفع', en: 'Strong Alert' },
};

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (audioCtx) return audioCtx;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    audioCtx = new Ctor();
    return audioCtx;
  } catch {
    return null;
  }
}

export function getSoundAlertsEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(STORAGE_ENABLED_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function setSoundAlertsEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_ENABLED_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

export function getAlertSoundTheme(): AlertSoundTheme {
  if (typeof window === 'undefined') return 'chime';
  try {
    const raw = window.localStorage.getItem(STORAGE_THEME_KEY) as AlertSoundTheme | null;
    return raw && raw in ALERT_SOUND_LABELS ? raw : 'chime';
  } catch {
    return 'chime';
  }
}

export function setAlertSoundTheme(theme: AlertSoundTheme): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_THEME_KEY, theme);
  } catch {
    // ignore
  }
}

export function unlockSoundAlerts(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

export function playTransactionAlert(
  variant: 'new' | 'signed' | 'warning' | 'test' = 'new',
  overrideTheme?: AlertSoundTheme,
): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }

  const theme = overrideTheme || getAlertSoundTheme();
  const now = ctx.currentTime;

  let oscType: OscillatorType = 'triangle';
  let volume = 0.24;
  let notes: { freq: number; start: number; dur: number }[] = [];

  if (theme === 'bell') {
    oscType = 'sine';
    volume = 0.26;
    notes =
      variant === 'warning'
        ? [
            { freq: 880, start: 0, dur: 0.22 },
            { freq: 659.25, start: 0.2, dur: 0.35 },
          ]
        : [
            { freq: 1046.5, start: 0, dur: 0.36 },
            { freq: 1318.5, start: 0.12, dur: 0.42 },
          ];
  } else if (theme === 'digital') {
    oscType = 'square';
    volume = 0.12;
    notes =
      variant === 'warning'
        ? [
            { freq: 740, start: 0, dur: 0.1 },
            { freq: 740, start: 0.14, dur: 0.1 },
            { freq: 587, start: 0.28, dur: 0.18 },
          ]
        : [
            { freq: 660, start: 0, dur: 0.09 },
            { freq: 880, start: 0.11, dur: 0.09 },
            { freq: 1100, start: 0.22, dur: 0.16 },
          ];
  } else if (theme === 'crystal') {
    oscType = 'sine';
    volume = 0.22;
    notes = [
      { freq: 783.99, start: 0, dur: 0.22 },
      { freq: 987.77, start: 0.11, dur: 0.24 },
      { freq: 1174.66, start: 0.22, dur: 0.34 },
      { freq: 1567.98, start: 0.33, dur: 0.42 },
    ];
  } else if (theme === 'loud') {
    oscType = 'sawtooth';
    volume = 0.22;
    notes = [
      { freq: 587.33, start: 0, dur: 0.16 },
      { freq: 880, start: 0.15, dur: 0.18 },
      { freq: 1174.66, start: 0.3, dur: 0.35 },
    ];
  } else {
    oscType = 'triangle';
    volume = 0.24;
    notes =
      variant === 'signed'
        ? [
            { freq: 587.33, start: 0, dur: 0.16 },
            { freq: 783.99, start: 0.13, dur: 0.18 },
            { freq: 1046.5, start: 0.26, dur: 0.34 },
          ]
        : variant === 'warning'
          ? [
              { freq: 622.25, start: 0, dur: 0.18 },
              { freq: 493.88, start: 0.16, dur: 0.28 },
            ]
          : variant === 'test'
            ? [
                { freq: 659.25, start: 0, dur: 0.14 },
                { freq: 880, start: 0.12, dur: 0.24 },
              ]
            : [
                { freq: 523.25, start: 0, dur: 0.16 },
                { freq: 659.25, start: 0.14, dur: 0.16 },
                { freq: 783.99, start: 0.28, dur: 0.32 },
              ];
  }

  try {
    notes.forEach((n) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = oscType;
      osc.frequency.setValueAtTime(n.freq, now + n.start);

      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(volume, now + n.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.02);
    });
  } catch {
    // ignore Web Audio playback errors
  }
}
