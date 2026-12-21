import { isDrawingNow } from './deferredWork.ts';

// Agendamento em idle do despejo de memória: request() só anota o
// pedido e (re)arma o relógio do silêncio. A fatia roda num timer após
// quietMs sem pedidos novos e, havendo requestIdleCallback, dentro
// dele. Pedido novo enquanto espera o idle (pintura retomou) devolve a
// fatia para a espera do silêncio. Genérico de propósito: quem chama
// decide o que a fatia faz e se ela ficou incompleta (deferred).

export function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export interface IdleSliceScheduler {
  /** Anota um pedido; true quando coalesceu num já agendado. */
  request: () => boolean;
  /** Cancela um agendamento ainda não executado (teardown/testes). */
  cancel: () => void;
}

export function createIdleSliceScheduler(options: {
  quietMs: number;
  timeoutMs: number;
  sliceMs: number;
  maxDeferMs: number;
  /** Roda uma fatia; true = incompleta, continua no próximo idle. */
  runSlice: (sliceMs: number) => boolean;
}): IdleSliceScheduler {
  const { quietMs, timeoutMs, sliceMs, maxDeferMs, runSlice } = options;
  let scheduled = false;
  let quietTimer: ReturnType<typeof setTimeout> | undefined;
  let idleHandle: number | undefined;
  let lastRequestAt = -Infinity;
  let requestSeq = 0;
  let idleDeferrals = 0;
  let idleWaitStartedAt: number | undefined;

  function armQuietTimer() {
    const wait = Math.max(0, quietMs - (nowMs() - lastRequestAt));
    quietTimer = setTimeout(onQuiet, wait);
    // No Node (testes), o timer pendente não segura o processo.
    (quietTimer as { unref?: () => void }).unref?.();
  }

  function onQuiet() {
    quietTimer = undefined;
    if (nowMs() - lastRequestAt < quietMs) {
      armQuietTimer();
      return;
    }
    scheduleIdleSlice();
  }

  function scheduleIdleSlice() {
    if (idleWaitStartedAt === undefined) idleWaitStartedAt = nowMs();
    if (typeof requestIdleCallback === 'function') {
      idleHandle = requestIdleCallback(onIdle, { timeout: timeoutMs });
    } else {
      // Sem idle callback (Node/Safari antigo): cede um timer entre fatias e
      // confere o silêncio de novo, para a continuação de uma fatia
      // também não cair no meio de uma pintura que retomou.
      quietTimer = setTimeout(() => {
        quietTimer = undefined;
        if (nowMs() - lastRequestAt < quietMs) {
          armQuietTimer();
          return;
        }
        idleWaitStartedAt = undefined;
        runIdleSlice(sliceMs);
      }, 0);
      (quietTimer as { unref?: () => void }).unref?.();
    }
  }

  function onIdle(deadline: IdleDeadline) {
    idleHandle = undefined;
    if (nowMs() - lastRequestAt < quietMs) {
      // Pintura/pen-up retomou enquanto esperávamos o idle: volta ao silêncio.
      idleDeferrals = 0;
      idleWaitStartedAt = undefined;
      armQuietTimer();
      return;
    }
    if (deadline.didTimeout && idleWaitStartedAt !== undefined &&
        nowMs() - idleWaitStartedAt < maxDeferMs) {
      // Sem idle de verdade até o timeout: a thread esteve ocupada (traço
      // longo, playback, export). Rodar agora cairia no meio do trabalho;
      // adia, com teto para a pressão não esperar para sempre.
      scheduleIdleSlice();
      return;
    }
    const remaining = typeof deadline.timeRemaining === 'function' ? deadline.timeRemaining() : sliceMs;
    if (!deadline.didTimeout && remaining < 2 && idleDeferrals < 3) {
      idleDeferrals++;
      scheduleIdleSlice();
      return;
    }
    idleDeferrals = 0;
    idleWaitStartedAt = undefined;
    runIdleSlice(Math.max(1, Math.min(sliceMs, remaining || sliceMs)));
  }

  function runIdleSlice(ms: number) {
    // Um traço longo pode não criar entradas novas no cache. Mesmo após
    // timeout ou entre fatias, aguarde a caneta e um novo período de silêncio.
    if (isDrawingNow()) {
      lastRequestAt = nowMs();
      armQuietTimer();
      return;
    }
    const seqAtStart = requestSeq;
    if (runSlice(ms)) {
      // Ainda há trabalho: continua no próximo idle, sem exigir novo
      // silêncio (se a pintura retomar, onIdle devolve à espera).
      scheduleIdleSlice();
      return;
    }
    if (requestSeq !== seqAtStart) {
      // Cresceu algo durante a fatia: novo ciclo de silêncio + idle.
      armQuietTimer();
      return;
    }
    scheduled = false;
  }

  return {
    request() {
      requestSeq++;
      lastRequestAt = nowMs();
      if (scheduled) return true;
      scheduled = true;
      armQuietTimer();
      return false;
    },
    cancel() {
      if (quietTimer !== undefined) clearTimeout(quietTimer);
      if (idleHandle !== undefined && typeof cancelIdleCallback === 'function') cancelIdleCallback(idleHandle);
      quietTimer = undefined;
      idleHandle = undefined;
      idleDeferrals = 0;
      idleWaitStartedAt = undefined;
      scheduled = false;
    }
  };
}
