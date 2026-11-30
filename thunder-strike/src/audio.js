// 每个音符依次为起始偏移、时长、起止频率、音量和波形。
const TONES = {
  gun: [[0, 0.07, 660, 240, 0.042, 'triangle']],
  missile: [[0, 0.19, 160, 620, 0.07, 'triangle']],
  kill: [[0, 0.1, 260, 66, 0.11, 'sawtooth']],
  medium: [[0, 0.16, 220, 52, 0.12, 'sawtooth'], [0.05, 0.23, 100, 38, 0.17, 'sine']],
  hit: [[0, 0.15, 500, 160, 0.18, 'triangle'], [0.13, 0.18, 380, 92, 0.16, 'triangle']],
  life: [[0, 0.12, 510, 670, 0.13, 'sine'], [0.095, 0.16, 690, 920, 0.15, 'sine']],
  shield: [[0, 0.23, 410, 680, 0.14, 'sine'], [0.10, 0.26, 680, 980, 0.13, 'triangle']],
  upgrade: [[0, 0.12, 392, 392, 0.09, 'triangle'], [0.085, 0.12, 494, 494, 0.11, 'triangle'], [0.17, 0.18, 740, 780, 0.14, 'triangle']],
  missileUpgrade: [[0, 0.08, 1160, 600, 0.09, 'square'], [0.105, 0.09, 820, 470, 0.07, 'triangle']],
  full: [[0, 0.12, 940, 680, 0.09, 'sine']],
  alarm: [[0, 0.25, 145, 88, 0.24, 'triangle'], [0.35, 0.32, 165, 73, 0.24, 'triangle']],
  warning: [[0, 0.23, 185, 465, 0.14, 'triangle']],
  phase: [[0, 0.18, 208, 85, 0.16, 'triangle']],
  breakthrough: [[0, 0.35, 130, 36, 0.28, 'sawtooth'], [0.28, 0.33, 70, 31, 0.24, 'sine']],
  next: [[0, 0.15, 390, 490, 0.11, 'triangle'], [0.11, 0.2, 520, 780, 0.12, 'sine']],
  death: [[0, 0.24, 440, 220, 0.18, 'triangle'], [0.19, 0.42, 220, 48, 0.2, 'triangle']],
  confirm: [[0, 0.12, 495, 360, 0.08, 'sine']],
};

const PRIORITY = new Set(['hit', 'death', 'alarm', 'warning', 'phase', 'breakthrough']);
const BACKGROUND = new Set(['gun', 'kill', 'medium']);

export class FlightAudio {
  constructor(enabled) {
    this.enabled = enabled;
    this.voices = new Set();
  }

  unlock() {
    if (!this.enabled) return;
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    if (!Audio) return;
    if (!this.context) {
      try {
        this.context = new Audio();
        this.master = this.context.createGain();
        this.master.gain.value = 0.54;
        this.master.connect(this.context.destination);
        this.background = this.context.createGain();
        this.background.connect(this.master);
      } catch {
        this.context = null;
        return;
      }
    }
    if (this.context.state !== 'running') this.context.resume().catch(() => {});
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (enabled) this.unlock();
    else this.stop();
  }

  stop() {
    if (!this.context) return;
    for (const voice of this.voices) {
      voice.stop();
      voice.disconnect();
    }
    this.voices.clear();
    this.background.gain.cancelScheduledValues(this.context.currentTime);
    this.background.gain.value = 1;
  }

  play(events) {
    if (!this.enabled || this.context?.state !== 'running' || document.hidden) return;
    const now = this.context.currentTime;
    let playedExplosion = false;
    const strongestExplosion = events.some(event => event.sound === 'medium' || event.sound === 'breakthrough');
    if (events.some(event => PRIORITY.has(event.sound))) {
      const volume = this.background.gain;
      volume.cancelScheduledValues(now);
      volume.setValueAtTime(0.2, now);
      volume.setValueAtTime(0.2, now + 0.24);
      volume.linearRampToValueAtTime(1, now + 0.46);
    }
    for (const { sound, detail } of events) {
      if (sound === 'kill' || sound === 'medium') {
        if (playedExplosion || (sound === 'kill' && strongestExplosion)) continue;
        playedExplosion = true;
      }
      for (const note of TONES[sound]) this.playNote(sound, detail, note, now);
    }
  }

  playNote(sound, detail, [delay, duration, from, to, volume, shape], now) {
    const ctx = this.context;
    const start = now + delay;
    const voice = ctx.createOscillator();
    const gain = ctx.createGain();
    voice.type = sound === 'gun' && detail >= 3 ? 'sawtooth' : shape;
    voice.frequency.setValueAtTime(sound === 'gun' && detail === 2 ? from * 0.86 : from, start);
    voice.frequency.exponentialRampToValueAtTime(to, start + duration);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    voice.connect(gain);
    gain.connect(BACKGROUND.has(sound) ? this.background : this.master);
    this.voices.add(voice);
    voice.onended = () => {
      this.voices.delete(voice);
      voice.disconnect();
      gain.disconnect();
    };
    voice.start(start);
    voice.stop(start + duration + 0.01);
  }
}
