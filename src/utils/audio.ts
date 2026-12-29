import { SoundTone } from '../types';

let audioCtx: AudioContext | null = null;
let soundDeliveries = 0;
const activeGains = new Set<GainNode>();
export function alertSoundDeliveries(): number { return soundDeliveries; }
export function stopAlertSounds() {
  for (const gain of activeGains) gain.disconnect();
  activeGains.clear();
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function unlockAlertAudio(): void { try { getAudioContext(); } catch { /* Browser audio is optional. */ } }
export async function activateAlertAudio():Promise<boolean>{try{const context=getAudioContext();if(!context)return false;await context.resume();return context.state==='running';}catch{return false;}}
export function alertAudioReady():boolean{return audioCtx?.state==='running';}

export function playAlertSound(tone: SoundTone = 'siren', volume = 0.8): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    soundDeliveries++;

    const gainNode = ctx.createGain();
    activeGains.add(gainNode);
    setTimeout(() => { gainNode.disconnect(); activeGains.delete(gainNode); }, 3000);
    gainNode.gain.setValueAtTime(Math.max(0.01, Math.min(volume, 1.0)), ctx.currentTime);
    gainNode.connect(ctx.destination);

    const now = ctx.currentTime;

    if (tone === 'confirmation') {
      [523.25, 659.25, 783.99].forEach((frequency, i) => {
        const oscillator = ctx.createOscillator();
        oscillator.type = 'sine'; oscillator.frequency.value = frequency;
        oscillator.connect(gainNode); oscillator.start(now + i * 0.16); oscillator.stop(now + i * 0.16 + 0.14);
      });
      gainNode.gain.setValueAtTime(volume * 0.35, now);
      gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    } else if (tone === 'siren') {
      // Urgent siren tone (alternating between 880Hz and 587Hz)
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc2.type = 'sine';

      // Modulator for siren wobble
      const mod = ctx.createOscillator();
      const modGain = ctx.createGain();
      mod.frequency.setValueAtTime(6, now); // 6 Hz warble
      modGain.gain.setValueAtTime(250, now);

      osc1.frequency.setValueAtTime(750, now);
      mod.connect(modGain);
      modGain.connect(osc1.frequency);

      osc2.frequency.setValueAtTime(500, now);

      gainNode.gain.setValueAtTime(volume * 0.7, now);
      gainNode.gain.linearRampToValueAtTime(volume * 0.9, now + 0.1);
      gainNode.gain.exponentialRampToValueAtTime(0.001, now + 1.2);

      osc1.connect(gainNode);
      osc2.connect(gainNode);

      mod.start(now);
      osc1.start(now);
      osc2.start(now);

      mod.stop(now + 1.2);
      osc1.stop(now + 1.2);
      osc2.stop(now + 1.2);
    } else if (tone === 'radar') {
      // Futuristic sweep ping
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1400, now);
      osc.frequency.exponentialRampToValueAtTime(300, now + 0.5);

      gainNode.gain.setValueAtTime(volume, now);
      gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.6);

      osc.connect(gainNode);
      osc.start(now);
      osc.stop(now + 0.6);
    } else if (tone === 'sonar') {
      // Submarine Sonar deep chime
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1046.5, now); // C6
      osc.frequency.setValueAtTime(1046.5, now + 0.05);

      gainNode.gain.setValueAtTime(volume * 0.8, now);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + 1.5);

      osc.connect(gainNode);
      osc.start(now);
      osc.stop(now + 1.5);
    } else if (tone === 'chime') {
      // Multi-tone pleasant trading chime (E5 -> G#5 -> B5 -> E6)
      const freqs = [659.25, 830.61, 987.77, 1318.51];
      freqs.forEach((freq, index) => {
        const osc = ctx.createOscillator();
        const noteGain = ctx.createGain();
        const startTime = now + index * 0.08;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, startTime);

        noteGain.gain.setValueAtTime(volume * 0.4, startTime);
        noteGain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.8);

        osc.connect(noteGain);
        noteGain.connect(gainNode);

        osc.start(startTime);
        osc.stop(startTime + 0.8);
      });
    } else {
      // Double High-tech pulse
      [0, 0.15].forEach((offset) => {
        const osc = ctx.createOscillator();
        const pulseGain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(1200, now + offset);

        pulseGain.gain.setValueAtTime(volume * 0.8, now + offset);
        pulseGain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.12);

        osc.connect(pulseGain);
        pulseGain.connect(gainNode);

        osc.start(now + offset);
        osc.stop(now + offset + 0.12);
      });
    }
  } catch (err) {
    console.warn('Audio alarm playback notice:', err);
  }
}
