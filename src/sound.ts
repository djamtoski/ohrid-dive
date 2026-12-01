// All sound is made in the browser with the Web Audio API: no sound files.
// Off until the person switches it on (browsers only allow sound after a click or key).

export interface SoundScene {
  /** the listener's height: negative under water */
  y: number;
  /** 0 = by the shore … 1 = high in the air */
  windy: number;
  motor: number;
  plane: { on: boolean; throttle: number; speed: number };
  night: number;
  /** true for one frame when a paddle blade goes in */
  paddle: boolean;
  /** true for one frame when the diver breathes out */
  breath: boolean;
  /** true for one frame on entering the water */
  splash: boolean;
}

export function createSound() {
  let ctx: AudioContext | null = null;
  let parts: ReturnType<typeof build> | null = null;
  let wasUnder = false;

  function build(c: AudioContext) {
    const noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const loop = () => { const s = c.createBufferSource(); s.buffer = noise; s.loop = true; s.start(); return s; };

    const master = c.createGain();
    master.gain.value = 0.7;
    const muffle = c.createBiquadFilter();
    muffle.type = 'lowpass';
    muffle.frequency.value = 18000;
    muffle.connect(master);
    master.connect(c.destination);

    const voice = (source: AudioNode, type: BiquadFilterType, frequency: number, q = 0.7) => {
      const filter = c.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = q;
      const gain = c.createGain();
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(muffle);
      return { filter, gain };
    };
    const lap = voice(loop(), 'bandpass', 520, 0.8);
    const wind = voice(loop(), 'bandpass', 700, 0.5);
    const deep = voice(loop(), 'lowpass', 260);

    const motorOsc = c.createOscillator();
    motorOsc.type = 'sawtooth';
    motorOsc.start();
    const motor = voice(motorOsc, 'lowpass', 600, 2);

    const engineOsc = c.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.start();
    const engineBuzz = c.createOscillator();
    engineBuzz.type = 'square';
    engineBuzz.start();
    const engine = voice(engineOsc, 'lowpass', 900, 1.2);
    engineBuzz.connect(engine.filter);

    // crickets: a high tone switched on and off quickly
    const cricketOsc = c.createOscillator();
    cricketOsc.frequency.value = 4300;
    cricketOsc.start();
    const chirp = c.createGain();
    chirp.gain.value = 0;
    const chirpLfo = c.createOscillator();
    chirpLfo.type = 'square';
    chirpLfo.frequency.value = 28;
    chirpLfo.start();
    chirpLfo.connect(chirp.gain);
    const crickets = c.createGain();
    crickets.gain.value = 0;
    cricketOsc.connect(chirp).connect(crickets).connect(muffle);

    const burst = (seconds: number, frequency: number, level: number) => {
      const s = c.createBufferSource();
      s.buffer = noise;
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = frequency;
      const g = c.createGain();
      g.gain.setValueAtTime(level, c.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + seconds);
      s.connect(f).connect(g).connect(muffle);
      s.start(c.currentTime, Math.random());
      s.stop(c.currentTime + seconds);
    };
    const bubbles = () => {
      for (let i = 0; i < 7; i++) {
        const o = c.createOscillator();
        const g = c.createGain();
        const t = c.currentTime + i * 0.07 + Math.random() * 0.04;
        o.frequency.setValueAtTime(300 + Math.random() * 300, t);
        o.frequency.exponentialRampToValueAtTime(900 + Math.random() * 500, t + 0.06);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.06, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
        o.connect(g).connect(muffle);
        o.start(t);
        o.stop(t + 0.1);
      }
    };
    return { master, muffle, lap, wind, deep, motor, motorOsc, engine, engineOsc, engineBuzz, crickets, burst, bubbles };
  }

  return {
    get on() { return !!ctx && ctx.state === 'running'; },

    async toggle(): Promise<boolean> {
      if (!ctx) {
        // the first switch only ever turns sound on
        ctx = new AudioContext();
        parts = build(ctx);
        await ctx.resume();
        return ctx.state === 'running';
      }
      if (ctx.state === 'running') await ctx.suspend();
      else await ctx.resume();
      return ctx.state === 'running';
    },

    update(s: SoundScene): void {
      if (!ctx || !parts || ctx.state !== 'running') return;
      const t = ctx.currentTime, P = parts;
      const set = (param: AudioParam, value: number) => param.setTargetAtTime(value, t, 0.15);
      const under = s.y < 0;
      set(P.muffle.frequency, under ? 520 : 18000);
      const nearSurface = Math.max(0, 1 - Math.abs(s.y) / 25);
      set(P.lap.gain.gain, under ? 0 : 0.07 * nearSurface * (0.7 + 0.3 * Math.sin(t * 0.7)));
      set(P.wind.gain.gain, under ? 0 : 0.015 + 0.09 * s.windy);
      set(P.wind.filter.frequency, 500 + 900 * s.windy);
      set(P.deep.gain.gain, under ? 0.16 : 0);
      set(P.motor.gain.gain, s.motor > 0 ? 0.035 + s.motor * 0.06 : 0);
      set(P.motorOsc.frequency, 48 + s.motor * 70);
      set(P.engine.gain.gain, s.plane.on ? 0.02 + s.plane.throttle * 0.07 : 0);
      set(P.engineOsc.frequency, 70 + s.plane.throttle * 70 + s.plane.speed * 0.6);
      set(P.engineBuzz.frequency, 35 + s.plane.throttle * 35);
      set(P.crickets.gain, !under && s.y < 40 ? s.night * 0.012 : 0);
      if (s.paddle) P.burst(0.35, 900, 0.18);
      if (s.breath) P.bubbles();
      if (s.splash || (under && !wasUnder)) P.burst(0.7, 600, 0.35);
      wasUnder = under;
    },
  };
}
