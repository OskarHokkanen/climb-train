// Interval timer engine + audio cues + screen wake lock.
// Timing is based on timestamps, so it stays correct even if the phone
// throttles the page for a moment.

let audioCtx = null;
let settingsRef = { sound: true, voice: true, ignoreSilent: false };

export function setAudioSettings(s) {
  settingsRef = s;
  applyAudioSession();
}

function applyAudioSession() {
  try {
    // Safari 16.4+: 'playback' plays even with the silent switch on (may pause other audio)
    if (navigator.audioSession) {
      navigator.audioSession.type = settingsRef.ignoreSilent ? 'playback' : 'auto';
    }
  } catch {}
}

// Must be called from a user tap (iOS requires a gesture to start audio).
export function unlockAudio() {
  applyAudioSession();
  try {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    // Play a silent blip so iOS fully unlocks output
    if (audioCtx) beep(440, 0.01, 0.0001);
  } catch {}
  try {
    if ('speechSynthesis' in window && settingsRef.voice) {
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      speechSynthesis.speak(u);
    }
  } catch {}
}

export function beep(freq = 880, dur = 0.12, vol = 0.35) {
  if (!settingsRef.sound || !audioCtx) return;
  try {
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  } catch {}
}

export function say(text) {
  if (!settingsRef.voice || !('speechSynthesis' in window)) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.05;
    u.lang = 'en-US';
    speechSynthesis.speak(u);
  } catch {}
}

// ---- Wake lock (keeps the screen on while training) ----
let wakeLock = null;
let wantWake = false;

export async function keepAwake(on) {
  wantWake = on;
  try {
    if (on && 'wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => (wakeLock = null));
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {
    wakeLock = null;
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && wantWake) keepAwake(true);
});

// ---- Build phase lists ----
// cfg: { sets, reps, work, restRep, restSet, prep, startSet }
export function buildPhases(cfg) {
  const phases = [];
  const sets = Math.max(1, Math.round(cfg.sets || 1));
  const reps = Math.max(1, Math.round(cfg.reps || 1));
  const startSet = cfg.startSet || 1;
  const base = { totalReps: reps, totalSets: sets };
  if (cfg.prep > 0) phases.push({ ...base, kind: 'prep', dur: cfg.prep, set: startSet, rep: 1 });
  for (let s = startSet; s <= sets; s++) {
    for (let r = 1; r <= reps; r++) {
      phases.push({ ...base, kind: 'work', dur: cfg.work, set: s, rep: r });
      if (r < reps && cfg.restRep > 0) phases.push({ ...base, kind: 'rest', dur: cfg.restRep, set: s, rep: r });
    }
    phases.push({ ...base, kind: 'setdone', dur: 0, set: s });
    if (s < sets && cfg.restSet > 0) phases.push({ ...base, kind: 'setrest', dur: cfg.restSet, set: s });
  }
  return phases;
}

export const PHASE_LABEL = {
  prep: 'Get ready',
  work: 'Go',
  rest: 'Rest',
  setrest: 'Set rest',
};

export class IntervalTimer {
  constructor(phases, { onTick, onPhase, onSetDone, onDone, workWord = 'Go' } = {}) {
    this.phases = phases;
    this.i = -1;
    this.onTick = onTick || (() => {});
    this.onPhase = onPhase || (() => {});
    this.onSetDone = onSetDone || (() => {});
    this.onDone = onDone || (() => {});
    this.workWord = workWord;
    this.paused = false;
    this.end = 0;
    this.remainingAtPause = 0;
    this.lastWhole = null;
    this.handle = null;
  }

  get phase() {
    return this.phases[this.i];
  }

  start() {
    keepAwake(true);
    this.next();
    this.handle = setInterval(() => this.tick(), 100);
  }

  next() {
    this.i++;
    // Fire zero-length bookkeeping phases
    while (this.phase && this.phase.kind === 'setdone') {
      this.onSetDone(this.phase.set);
      this.i++;
    }
    if (!this.phase) return this.finish();
    const p = this.phase;
    this.end = Date.now() + p.dur * 1000;
    this.lastWhole = Math.ceil(p.dur);
    this.cue(p);
    this.onPhase(p, this.i);
    this.onTick(p.dur, p);
  }

  cue(p) {
    if (p.kind === 'work') {
      beep(1320, 0.35, 0.45);
      say(this.workWord);
    } else if (p.kind === 'rest') {
      beep(660, 0.3, 0.4);
      say('Rest');
    } else if (p.kind === 'setrest') {
      beep(660, 0.3, 0.4);
      setTimeout(() => beep(520, 0.3, 0.4), 220);
      say('Set done. Rest');
    } else if (p.kind === 'prep') {
      say('Get ready');
    }
  }

  tick() {
    if (this.paused || !this.phase) return;
    const remaining = (this.end - Date.now()) / 1000;
    const whole = Math.ceil(remaining);
    if (whole !== this.lastWhole) {
      this.lastWhole = whole;
      if (whole <= 3 && whole >= 1 && this.phase.dur >= 4) beep(880, 0.1, 0.3);
    }
    this.onTick(remaining, this.phase);
    if (remaining <= 0) this.next();
  }

  togglePause() {
    if (!this.phase) return;
    if (this.paused) {
      this.end = Date.now() + this.remainingAtPause * 1000;
      this.paused = false;
    } else {
      this.remainingAtPause = Math.max(0, (this.end - Date.now()) / 1000);
      this.paused = true;
    }
    return this.paused;
  }

  // Add or remove seconds from the current phase (e.g. extend rest)
  adjust(sec) {
    if (this.paused) this.remainingAtPause = Math.max(1, this.remainingAtPause + sec);
    else this.end = Math.max(Date.now() + 1000, this.end + sec * 1000);
  }

  skip() {
    if (!this.phase) return;
    this.paused = false;
    this.next();
  }

  stop() {
    clearInterval(this.handle);
    this.handle = null;
    this.phases = [];
    try { speechSynthesis.cancel(); } catch {}
  }

  finish() {
    clearInterval(this.handle);
    this.handle = null;
    beep(1046, 0.18, 0.4);
    setTimeout(() => beep(1318, 0.3, 0.4), 200);
    say('Done');
    this.onDone();
  }
}
