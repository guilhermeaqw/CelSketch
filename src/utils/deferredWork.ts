// Trabalho adiado pós pen-up: thumbnail, autosave, timelapse e warmup de
// playback não podem competir com a finalização do traço nem com o próximo.
//
// Um agendador por consumidor, com três garantias:
// - quiet: só roda depois de `quietMs` sem novo schedule() (edições em rajada
//   empurram a janela e coalescem num único run, que lê o estado mais novo);
// - idle: depois do quiet, espera requestIdleCallback com orçamento mínimo,
//   em vez de cair no próximo frame junto do pen-up;
// - teto: `maxWaitMs` desde o primeiro schedule() limita o adiamento numa
//   rajada longa, para o trabalho não ficar velho demais.
//
// A única exceção ao teto é o traço em andamento (__celsketchDrawing): com a
// caneta no papel o trabalho espera, custe o que custar. Quem precisa do
// resultado já (fechar o projeto, exportar o timelapse) chama flush().

export interface DeferredWorkOptions {
  /** Silêncio exigido após o último schedule(). Padrão 120ms. */
  quietMs?: number;
  /** Adiamento máximo desde o primeiro schedule() do ciclo. Padrão 1000ms. */
  maxWaitMs?: number;
  /** Timeout do requestIdleCallback: força o run se nunca houver idle. */
  idleTimeoutMs?: number;
  /** Orçamento mínimo de idle para aceitar rodar sem esperar mais. */
  minIdleMs?: number;
}

export interface DeferredWork {
  /** Agenda (ou reagenda) o run. `quietMs` sobrescreve o quiet deste ciclo. */
  schedule(quietMs?: number): void;
  cancel(): void;
  /** Roda já, se houver run pendente. Para flush de fechamento/exportação. */
  flush(): void;
  pending(): boolean;
}

type IdleHost = {
  requestIdleCallback?: (cb: (deadline: IdleDeadline) => void, opts?: { timeout: number }) => number;
  cancelIdleCallback?: (id: number) => void;
  __celsketchDrawing?: boolean;
};

const host = () => globalThis as IdleHost & typeof globalThis;

export function isDrawingNow(): boolean {
  return !!host().__celsketchDrawing;
}

// Com a caneta no papel, só re-checar de tempos em tempos; nada de girar.
const DRAWING_POLL_MS = 90;

// Vários consumidores podem receber o mesmo período ocioso após o pen-up.
// Espaça os inícios sem reter closures nem atrasar primeiras pinturas e continuações com quiet zero.
let nextStart = 0;

export function createDeferredWork(task: () => void, options: DeferredWorkOptions = {}): DeferredWork {
  let continuation = false;
  const quietMs = options.quietMs ?? 120;
  const maxWaitMs = options.maxWaitMs ?? 1000;
  const idleTimeoutMs = options.idleTimeoutMs ?? 500;
  const minIdleMs = options.minIdleMs ?? 4;

  let scheduled = false;
  let firstAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let idle: number | undefined;

  function clearPending() {
    if (timer !== undefined) host().clearTimeout(timer);
    if (idle !== undefined) host().cancelIdleCallback?.(idle);
    timer = idle = undefined;
  }

  function run() {
    // Limpa antes da tarefa: ela pode reagendar a si mesma (próxima fatia
    // do timelapse/warmup, retry do autosave) como um ciclo novo.
    scheduled = false;
    clearPending();
    task();
  }

  function armTimer(delay: number) {
    clearPending();
    timer = host().setTimeout(onQuiet, Math.max(0, delay));
  }

  function onQuiet() {
    timer = undefined;
    if (!scheduled) return;
    if (isDrawingNow()) {
      armTimer(DRAWING_POLL_MS);
      return;
    }
    requestIdle();
  }

  function requestIdle() {
    const request = host().requestIdleCallback;
    if (!request) {
      // Sem idle callback (navegador antigo/teste): o quiet já tirou o
      // trabalho do pen-up; um macrotask basta para não bloquear input.
      timer = host().setTimeout(() => {
        timer = undefined;
        if (!scheduled) return;
        if (isDrawingNow()) armTimer(DRAWING_POLL_MS);
        else run();
      }, 0);
      return;
    }
    const remaining = firstAt + maxWaitMs - performance.now();
    const timeout = Math.max(50, Math.min(idleTimeoutMs, remaining));
    idle = request.call(host(), onIdle, { timeout });
  }

  function onIdle(deadline: IdleDeadline) {
    idle = undefined;
    if (!scheduled) return;
    if (isDrawingNow()) {
      armTimer(DRAWING_POLL_MS);
      return;
    }
    // Idle curto demais e ainda dentro do teto: espera uma fatia melhor em
    // vez de estourar o frame. No timeout (didTimeout) roda assim mesmo.
    const now = performance.now();
    if (!deadline.didTimeout && now - firstAt < maxWaitMs) {
      if (!continuation && now < nextStart) {
        armTimer(Math.min(nextStart - now, firstAt + maxWaitMs - now));
        return;
      }
      if (deadline.timeRemaining() < minIdleMs) {
        requestIdle();
        return;
      }
    }
    if (!continuation) nextStart = now + 8;
    run();
  }

  return {
    schedule(quietOverrideMs?: number) {
      const now = performance.now();
      if (!scheduled) {
        scheduled = true;
        firstAt = now;
      }
      // Novo schedule() durante o idle volta para o quiet: chegou edição
      // nova, o run pendente leria estado velho se rodasse agora.
      const quiet = quietOverrideMs ?? quietMs;
      continuation = quiet === 0;
      if (continuation) {
        // Continuação (próxima fatia): sem quiet, direto para o idle.
        clearPending();
        if (isDrawingNow()) armTimer(DRAWING_POLL_MS);
        else requestIdle();
        return;
      }
      const remaining = firstAt + maxWaitMs - now;
      armTimer(Math.min(quiet, Math.max(0, remaining)));
    },
    cancel() {
      scheduled = false;
      clearPending();
    },
    flush() {
      if (scheduled) run();
    },
    pending() {
      return scheduled;
    }
  };
}
