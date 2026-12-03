let ctx = null, master = null, muted = false, started = false;
export function setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.8; }
function tone(f, t0, dur, type = 'sine', vol = .2, f2 = null, dest = master) {
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f, t0); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + .008); g.gain.exponentialRampToValueAtTime(.0001, t0 + dur); o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + dur + .02);
}
function noise(t0, dur, vol = .2, freq = 2000) {
  const n = ctx.sampleRate * dur, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = ctx.createBufferSource(); s.buffer = b; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; const g = ctx.createGain(); g.gain.value = vol; s.connect(f); f.connect(g); g.connect(master); s.start(t0);
}
export function initAudio() {
  if (started) return; started = true;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)(); master = ctx.createGain(); master.gain.value = muted ? 0 : .8; master.connect(ctx.destination);
    // ambient bed: two detuned drones through a slow filter, plus a soft pulse
    const bed = ctx.createGain(); bed.gain.value = .05; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; bed.connect(lp); lp.connect(master);
    [73.42, 73.9, 110, 146.83, 220.4].forEach((f, i) => { const o = ctx.createOscillator(); o.type = i < 2 ? 'sawtooth' : 'triangle'; o.frequency.value = f; const g = ctx.createGain(); g.gain.value = i < 2 ? .5 : .22; o.connect(g); g.connect(bed); o.start(); });
    const lfo = ctx.createOscillator(); lfo.frequency.value = .07; const lg = ctx.createGain(); lg.gain.value = 240; lfo.connect(lg); lg.connect(lp.frequency); lfo.start();
    const seq = [146.83, 174.61, 220, 174.61, 130.81, 174.61, 220, 261.63]; let step = 0;
    setInterval(() => { if (!ctx || muted) return; const t = ctx.currentTime + .05; tone(seq[step % 8] * 2, t, .5, 'triangle', .035); if (step % 4 === 0) tone(55, t, .5, 'sine', .16, 38); step++; }, 600);
  } catch (e) { ctx = null; }
}
export function sfx(name, v = 0) {
  if (!ctx || muted) return; const t = ctx.currentTime + .01;
  switch (name) {
    case 'hop': tone(320, t, .16, 'triangle', .16, 620); noise(t, .08, .05, 3000); break;
    case 'scan': tone(1200, t, .3, 'square', .025, 1900); break;
    case 'num': tone([523, 440, 370, 311, 277, 262, 247][v] || 247, t, .32, 'triangle', .2); tone(([523, 440, 370, 311, 277, 262, 247][v] || 247) * 2, t + .05, .25, 'sine', .08); break;
    case 'bug': tone(1568, t, .09, 'sine', .14); tone(2093, t + .07, .14, 'sine', .14); break;
    case 'tick': tone(880, t, .05, 'square', .06); break;
    case 'seal': tone(196, t, .5, 'sawtooth', .1, 98); tone(784, t + .05, .4, 'sine', .1); noise(t, .25, .08, 900); break;
    case 'sanct': [294, 370, 440, 587].forEach((f, i) => tone(f, t + i * .07, .7, 'triangle', .11)); break;
    case 'good': [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * .08, .4, 'triangle', .13)); break;
    case 'bad': tone(220, t, .35, 'sawtooth', .1, 150); break;
    case 'shield': noise(t, .5, .2, 5200); tone(1760, t, .5, 'sine', .12, 600); break;
    case 'alarm': [0, .18, .36].forEach(d => tone(620, t + d, .16, 'sawtooth', .13, 410)); tone(55, t, .8, 'sine', .3, 30); break;
    case 'bank': [659, 784, 988, 1319, 1568].forEach((f, i) => tone(f, t + i * .06, .35, 'triangle', .12)); break;
    case 'win': [294, 370, 440, 587, 740, 880, 1175].forEach((f, i) => tone(f, t + i * .09, .9, 'triangle', .12)); tone(73, t, 1.6, 'sine', .3, 36); break;
  }
}
