

// Adaptive hardware detection & Eco mode scaling (runs smoothly on no-GPU PCs, scales up on strong GPUs)
export let globalEcoMode = false;

export function setGlobalEcoMode(eco: boolean) {
  globalEcoMode = eco;
}
