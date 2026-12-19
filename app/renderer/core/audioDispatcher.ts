import { AudioData } from '@shared/types/vimp';
import {
  followEnvelope,
  getFrequencyEndIndex,
  getInterpolatedValue,
  getRMS,
} from '@renderer/utils/audioMath';
import getPlayer from './player';
import { Player } from '@renderer/types';

type AudioListener = (data: AudioData, frameCount: number) => void;

// TODO Suavização baseada no FPS (multiplicar)
const FPS = 60;
const FRAME_TIME = 1000 / FPS;

/**
 * Gerencia os listeners e os notifica com os dados de áudio em tempo real.
 */
class AudioDispatcher {
  private player: Player;
  constructor(player: Player) {
    this.player = player;
  }

  private listeners = new Set<AudioListener>();
  private animationFrameId: number | null = null;
  private isPlaying = false;
  private frameCount = 0;
  private lastTime = 0;

  // Linha de corte das frequências (Hz)
  private minFrequency = 20;
  private subBassCutoff = 105;
  private bassCutoff = 125;
  private midCutoff = 4000;
  private maxFrequency = 16000;
  private frequencyIndices = {
    min: getFrequencyEndIndex(this.minFrequency),
    subBass: getFrequencyEndIndex(this.subBassCutoff),
    bass: getFrequencyEndIndex(this.bassCutoff),
    mids: getFrequencyEndIndex(this.midCutoff),
    max: getFrequencyEndIndex(this.maxFrequency),
  };

  public numPoints = 300;
  private dataArraySize = this.frequencyIndices.max;
  private frequencyArray = new Uint8Array(this.dataArraySize);
  private timeDomainArray = new Uint8Array(this.dataArraySize);

  private audioData: AudioData = {
    rmsLevel: 0,
    bass: 0,
    mids: 0,
    trebles: 0,
    frequencyData: new Float32Array(this.numPoints),
    linearFrequencyData: new Float32Array(this.numPoints),
  };

  // Core functions

  subscribe(callback: AudioListener) {
    this.listeners.add(callback);
    if (!this.animationFrameId) this.start();
    return () => {
      this.listeners.delete(callback);
      if (this.listeners.size === 0) this.stop();
    };
  }

  setIsPlaying(isPlaying: boolean) {
    this.isPlaying = isPlaying;
  }

  private start() {
    if (this.animationFrameId) return;
    this.animationFrameId = requestAnimationFrame(this.loop);
  }

  private stop() {
    if (this.animationFrameId) cancelAnimationFrame(this.animationFrameId);
    this.animationFrameId = null;
  }

  private loop = (time: number) => {
    const elapsed = time - this.lastTime;

    if (elapsed >= FRAME_TIME) {
      const deltaTime = Math.min(elapsed / 1000, 0.1);
      this.lastTime = time;
      this.frameCount++;
      this.updateAudioData(deltaTime);

      this.listeners.forEach((listener) =>
        listener(this.audioData, this.frameCount),
      );
    }

    this.animationFrameId = requestAnimationFrame(this.loop);
  };

  // Audio processing

  private updateAudioData(deltaTime: number) {
    if (!this.isPlaying) {
      this.decayValues();
      return;
    }

    this.player.getAnalyzerTimeDomain(this.timeDomainArray);
    this.player.getAnalyserFrequency(this.frequencyArray);

    this.calculateFrequencyData(deltaTime);
    this.calculateRmsLevel();
    this.calculateFrequencyBands();
  }

  private calculateFrequencyData(deltaTime: number) {
    const sampleRate = this.player.getSampleRate();
    const fftSize = this.player.getAnalyzerFftSize();
    const hzPerBin = sampleRate / fftSize;

    const minFreq = this.minFrequency;
    const maxFreq = this.maxFrequency;
    const freqRatio = maxFreq / minFreq;

    for (let i = 0; i < this.numPoints; i++) {
      const position = i / (this.numPoints - 1);

      // Mapeamento logarítmico perceptual entre minFrequency e maxFrequency
      const targetFreq = minFreq * Math.pow(freqRatio, position);
      const rawIndexFloat = targetFreq / hzPerBin;

      const interpolatedValue =
        getInterpolatedValue(this.frequencyArray, rawIndexFloat) / 255;

      this.audioData.frequencyData[i] = followEnvelope(
        this.audioData.frequencyData[i],
        interpolatedValue,
        0.85,
        0.35,
        deltaTime,
      );
    }
  }

  /**
   * Calcula o nível RMS do áudio
   */
  private calculateRmsLevel() {
    const smoothingFactor = 0.85;
    const previousRms = this.audioData.rmsLevel;
    const rawRms = getRMS(this.timeDomainArray, (value) => value / 128 - 1);
    const target = Math.sqrt(rawRms);
    this.audioData.rmsLevel =
      previousRms + (target - previousRms) * smoothingFactor;
  }

  /**
   * Calcula os níveis de graves, médios e agudos
   */
  private calculateFrequencyBands() {
    const idx = this.frequencyIndices;
    const bassBins = this.frequencyArray.subarray(idx.subBass, idx.bass);
    const midsBins = this.frequencyArray.subarray(idx.bass, idx.mids);
    const trebleBins = this.frequencyArray.subarray(idx.mids, idx.max);

    const previousBass = this.audioData.bass;
    const previousMids = this.audioData.mids;
    const previousTrebles = this.audioData.trebles;

    const normalization = (value: number) => value / 255;
    const bassRaw = getRMS(bassBins, normalization);
    const midsRaw = getRMS(midsBins, normalization);
    const trebleRaw = getRMS(trebleBins, normalization);

    this.audioData.bass = followEnvelope(previousBass, bassRaw, 0.88, 0.6);
    this.audioData.mids = followEnvelope(previousMids, midsRaw, 0.85, 0.6);
    this.audioData.trebles = followEnvelope(
      previousTrebles,
      trebleRaw,
      0.85,
      0.6,
    );
  }

  /**
   * Suavemente zera os valores calculados
   */
  private decayValues() {
    const decayFactor = 0.8;

    for (let i = 0; i < this.audioData.frequencyData.length; i++) {
      this.audioData.frequencyData[i] *= decayFactor;
      this.audioData.linearFrequencyData[i] *= decayFactor;
    }

    this.audioData.rmsLevel *= decayFactor;
    this.audioData.bass *= decayFactor;
    this.audioData.mids *= decayFactor;
    this.audioData.trebles *= decayFactor;
  }
}

const playerInstance = getPlayer();
export const audioDispatcher = new AudioDispatcher(playerInstance);
