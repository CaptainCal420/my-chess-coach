// Real-Time Web Audio Lip-Sync Avatar for Captain Calico (avatar.js)
// Uses 5 photoreal Captain Calico viseme sprites (closed, blink, narrow, round, wide)
// driven at 60 FPS by live Web Audio AnalyserNode frequency bands + natural blinking & head bob.

export class CalicoAvatar {
  constructor(canvasList = []) {
    this.canvases = canvasList.filter(Boolean);
    this.images = {};
    this.loaded = false;

    this.audioCtx = null;
    this.analyser = null;
    this.freqData = null;
    this.sourceNodes = new WeakMap();

    this.isSpeaking = false;
    this.mood = null; // 'hype' | 'heartbreak' | null
    this.smoothEnergy = 0;
    this.smoothWide = 0;
    this.headPhase = 0;
    this.blinkTimer = 2.8;
    this.blinkProgress = 0; // >0 while blinking
    this.lastTs = performance.now();

    this._preload();
    this._startLoop();
  }

  _preload() {
    const names = ['closed', 'blink', 'narrow', 'round', 'wide'];
    let done = 0;
    for (const name of names) {
      const img = new Image();
      img.src = `./assets/calico_visemes/${name}.jpg`;
      img.onload = () => {
        done++;
        if (done === names.length) {
          this.loaded = true;
          this._drawFrame(0, 0, 0, 0);
        }
      };
      this.images[name] = img;
    }
  }

  attachAudio(audioEl, mood = null) {
    this.isSpeaking = true;
    this.mood = mood;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.audioCtx) {
        this.audioCtx = new AudioCtx();
        this.analyser = this.audioCtx.createAnalyser();
        this.analyser.fftSize = 256;
        this.analyser.smoothingTimeConstant = 0.42;
        this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
        this.analyser.connect(this.audioCtx.destination);
      }
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      if (!this.sourceNodes.has(audioEl)) {
        const src = this.audioCtx.createMediaElementSource(audioEl);
        src.connect(this.analyser);
        this.sourceNodes.set(audioEl, src);
      }
    } catch {
      // Fallback: synthetic syllable envelope still animates lips smoothly if Web Audio is blocked
    }
  }

  stopSpeaking() {
    this.isSpeaking = false;
    this.mood = null;
  }

  _sampleAudio(dt) {
    if (!this.isSpeaking) {
      this.smoothEnergy *= Math.exp(-dt * 16);
      this.smoothWide *= Math.exp(-dt * 14);
      return;
    }

    let rawEnergy = 0;
    let rawHigh = 0;

    if (this.analyser && this.freqData) {
      this.analyser.getByteFrequencyData(this.freqData);
      // Sample rate ~48kHz, 128 bins => ~187Hz/bin
      // Low-mid jaw/vowel band: bins 1..8 (~187Hz..1500Hz)
      let lowSum = 0;
      for (let i = 1; i <= 8; i++) lowSum += this.freqData[i];
      // Upper formant band: bins 9..22 (~1680Hz..4100Hz)
      let hiSum = 0;
      for (let i = 9; i <= 22; i++) hiSum += this.freqData[i];

      rawEnergy = Math.min(1.0, (lowSum / (8 * 255)) * 2.15);
      rawHigh = Math.min(1.0, (hiSum / (14 * 255)) * 2.4);
    }

    // Gentle fallback if AnalyserNode returns 0 due to browser CORS/policy
    if (rawEnergy < 0.01) {
      const t = performance.now() / 1000;
      rawEnergy = 0.25 + 0.45 * Math.abs(Math.sin(t * 11.5) * Math.cos(t * 4.3));
      rawHigh = 0.2 + 0.4 * Math.abs(Math.sin(t * 7.8));
    }

    // Hype clips open wider and snappier
    const boost = this.mood === 'hype' ? 1.22 : (this.mood === 'heartbreak' ? 0.96 : 1.05);
    const targetE = Math.min(1.0, rawEnergy * boost);
    const targetW = Math.min(1.0, rawHigh * boost);

    const attack = targetE > this.smoothEnergy ? 24 : 15;
    this.smoothEnergy += (targetE - this.smoothEnergy) * Math.min(1, dt * attack);
    this.smoothWide += (targetW - this.smoothWide) * Math.min(1, dt * 18);
  }

  _startLoop() {
    const tick = (now) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - this.lastTs) / 1000));
      this.lastTs = now;

      this._sampleAudio(dt);

      // Natural blinking every 3.2 - 5.6 seconds
      if (this.blinkProgress > 0) {
        this.blinkProgress += dt * 7.5;
        if (this.blinkProgress >= 1) this.blinkProgress = 0;
      } else {
        this.blinkTimer -= dt;
        if (this.blinkTimer <= 0) {
          this.blinkProgress = 0.01;
          this.blinkTimer = 3.2 + Math.random() * 2.6;
        }
      }

      if (this.isSpeaking) {
        this.headPhase += dt * (this.mood === 'hype' ? 9.5 : 6.2);
      } else {
        this.headPhase += dt * 1.4;
      }

      const blinkAlpha = this.blinkProgress > 0 ? Math.sin(this.blinkProgress * Math.PI) : 0;
      const bobY = this.isSpeaking
        ? Math.sin(this.headPhase) * (1.2 + this.smoothEnergy * 2.2)
        : Math.sin(this.headPhase) * 0.45;
      const tiltRad = this.isSpeaking
        ? Math.sin(this.headPhase * 0.55) * (this.mood === 'hype' ? 0.032 : 0.018) * (0.4 + this.smoothEnergy)
        : 0;

      if (this.loaded) {
        this._drawFrame(this.smoothEnergy, this.smoothWide, blinkAlpha, bobY, tiltRad);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  _drawFrame(energy, wideBias, blinkAlpha, bobY = 0, tiltRad = 0) {
    const baseImg = this.images.closed;
    if (!baseImg) return;

    // Pick target viseme and smooth blend weight from live audio energy
    let activeImg = null;
    let activeAlpha = 0;
    if (energy > 0.07) {
      if (energy < 0.34) {
        activeImg = this.images.narrow;
        activeAlpha = Math.min(1, (energy - 0.06) / 0.24);
      } else if (energy < 0.66) {
        activeImg = wideBias > 0.48 ? this.images.wide : this.images.round;
        activeAlpha = Math.min(1, (energy - 0.18) / 0.32);
      } else {
        activeImg = this.images.wide;
        activeAlpha = Math.min(1, 0.72 + (energy - 0.6) * 0.7);
      }
    }

    for (const canvas of this.canvases) {
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      ctx.save();
      ctx.translate(w / 2, h / 2 + bobY);
      if (tiltRad) ctx.rotate(tiltRad);
      const scale = 1.03 + energy * 0.025;
      ctx.scale(scale, scale);

      ctx.globalAlpha = 1;
      ctx.drawImage(baseImg, -w / 2, -h / 2, w, h);

      if (activeImg && activeAlpha > 0.02) {
        ctx.globalAlpha = activeAlpha;
        ctx.drawImage(activeImg, -w / 2, -h / 2, w, h);
      }

      if (blinkAlpha > 0.05 && this.images.blink && energy < 0.35) {
        ctx.globalAlpha = blinkAlpha * 0.92;
        ctx.drawImage(this.images.blink, -w / 2, -h / 2, w, h);
      }

      ctx.restore();
    }
  }
}
