/**
 * Ego-car engine sound, synthesised by the engine-sound-generator AudioWorklet
 * (MIT, Antonio-R1, vendored in public/media/audio/). No audio files are used.
 *
 * Browsers only allow audio after a user gesture, so the context is created on the
 * first call to `unlock()` (from a key press). Any failure (no AudioWorklet, blocked
 * audio) disables the sound silently; the simulation never depends on it.
 */

/** Waveguide set-up from the generator's demo: a 4-cylinder petrol engine. */
const ENGINE_PARAMETERS = {
  cylinders: 4,
  intakeWaveguideLength: 100,
  exhaustWaveguideLength: 100,
  extractorWaveguideLength: 100,
  intakeOpenReflectionFactor: 0.01,
  intakeClosedReflectionFactor: 0.95,
  exhaustOpenReflectionFactor: 0.01,
  exhaustClosedReflectionFactor: 0.95,
  ignitionTime: 0.016,
  straightPipeWaveguideLength: 128,
  straightPipeReflectionFactor: 0.01,
  mufflerElementsLength: [10, 15, 20, 25],
  action: 0.1,
  outletWaveguideLength: 5,
  outletReflectionFactor: 0.01,
};

/** Master volume heard inside the cabin. */
const CABIN_VOLUME = 0.08;
/** The cabin damps high frequencies of the intake and exhaust noise. */
const CABIN_LOWPASS_HZ = 1600;
/** Smoothing of rpm and volume changes in seconds. */
const SMOOTHING = 0.12;

export class EngineSound {
  private context?: AudioContext;
  private node?: AudioWorkletNode;
  private master?: GainNode;
  private failed = false;
  private starting = false;

  constructor(
    private workletUrl: string,
    private enabled: boolean,
  ) {}

  get isEnabled(): boolean {
    return this.enabled;
  }

  /** Call from a user gesture. Creates the audio graph once. */
  unlock(): void {
    if (!this.enabled || this.context || this.failed || this.starting) return;
    void this.start();
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!this.context) {
      if (enabled) this.unlock();
      return;
    }
    void (enabled ? this.context.resume() : this.context.suspend()).catch(() => undefined);
  }

  /** Feeds the current engine state; `audible` is false in menus and pauses. */
  update(rpm: number, throttle: number, audible: boolean): void {
    if (!this.context || !this.node || !this.master) return;
    const now = this.context.currentTime;
    this.node.parameters.get('rpm')?.setTargetAtTime(rpm, now, SMOOTHING);
    this.node.parameters.get('throttle')?.setTargetAtTime(Math.min(1, Math.max(0, throttle)), now, SMOOTHING);
    this.master.gain.setTargetAtTime(audible && this.enabled ? CABIN_VOLUME : 0, now, SMOOTHING);
  }

  dispose(): void {
    void this.context?.close().catch(() => undefined);
    this.context = undefined;
    this.node = undefined;
    this.master = undefined;
  }

  private async start(): Promise<void> {
    this.starting = true;
    try {
      // The worklet's filters assume 44.1 kHz.
      const context = new AudioContext({ sampleRate: 44100 });
      await context.audioWorklet.addModule(this.workletUrl);
      const node = new AudioWorkletNode(context, 'engine-sound-processor', {
        numberOfInputs: 0,
        numberOfOutputs: 3,
        processorOptions: ENGINE_PARAMETERS,
      });
      const lowpass = context.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = CABIN_LOWPASS_HZ;
      const master = context.createGain();
      master.gain.value = 0;
      // Outputs: 0 = intake, 1 = engine block vibrations, 2 = exhaust outlet.
      for (let output = 0; output < 3; output++) node.connect(lowpass, output);
      lowpass.connect(master);
      master.connect(context.destination);
      this.context = context;
      this.node = node;
      this.master = master;
      if (!this.enabled) await context.suspend();
    } catch (error) {
      this.failed = true;
      console.warn('Engine sound unavailable:', error);
    } finally {
      this.starting = false;
    }
  }
}
