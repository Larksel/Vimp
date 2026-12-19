import getPlayer from "@renderer/core/player";

// TODO Suavização baseada no FPS (multiplicar)
export function getRMS(
  data: Uint8Array,
  normalizationFunc?: (value: number) => number,
): number {
  if (data.length === 0) return 0;

  let sumSquares = 0;
  for (const value of data) {
    const normalized = normalizationFunc ? normalizationFunc(value) : value;
    sumSquares += normalized ** 2;
  }

  const squareRoot = Math.sqrt(sumSquares / data.length);
  return Math.min(squareRoot, 1);
}

export function getFrequencyEndIndex(frequency: number) {
  const player = getPlayer();
  const sampleRate = player.getSampleRate();
  const fftSize = player.getAnalyzerFftSize();
  const hzPerBin = sampleRate / fftSize;

  return Math.floor(frequency / hzPerBin);
}

/**
 * Gera pontos adicionais e suaviza as curvas
 */
export function getInterpolatedValue(
  data: Uint8Array,
  targetIndex: number,
): number {
  // Índice base inteiro e posição fracionária entre bins
  const baseIndex = Math.floor(targetIndex);
  const fraction = targetIndex - baseIndex;

  // Índices dos pontos de controle
  const previousIndex = Math.max(baseIndex - 1, 0);
  const currentIndex = Math.min(Math.max(baseIndex, 0), data.length - 1);
  const nextIndex = Math.min(baseIndex + 1, data.length - 1);
  const nextNextIndex = Math.min(baseIndex + 2, data.length - 1);

  // Valores dos pontos de controle
  const previousValue = data[previousIndex] ?? 0;
  const currentValue = data[currentIndex] ?? 0;
  const nextValue = data[nextIndex] ?? 0;
  const nextNextValue = data[nextNextIndex] ?? 0;

  const fractionSquared = fraction * fraction;
  const fractionCubed = fractionSquared * fraction;

  const result =
    0.5 *
    (2 * currentValue +
      (nextValue - previousValue) * fraction +
      (2 * previousValue - 5 * currentValue + 4 * nextValue - nextNextValue) *
        fractionSquared +
      (-previousValue + 3 * currentValue - 3 * nextValue + nextNextValue) *
        fractionCubed);

  // Evita overshoot do Catmull-Rom fora de [0, 255]
  return Math.min(Math.max(result, 0), 255);
}

/**
 * Suavização exponencial.
 * attack/release: velocidade de resposta
 */
export function followEnvelope(
  current: number,
  target: number,
  attack = 0.85,
  release = 0.35,
  deltaTime = 1 / 60,
): number {
  const rate = target > current ? attack : release;
  // Normaliza o coeficiente para 60Hz de referência
  const coeff = 1 - Math.pow(1 - rate, deltaTime * 60);
  return current + (target - current) * coeff;
}