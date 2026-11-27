// Quando sincronizar: ao voltar para o app, ao recuperar a conexão e a cada
// minuto com o app visível. O iOS não tem sincronização em segundo plano,
// então nada acontece com o app fechado.

export function startAutoSync(store, { intervalMs = 60000 } = {}) {
  if (typeof document === 'undefined') return () => {};
  const tick = () => {
    if (document.visibilityState === 'visible') store.autoSync();
  };
  const offline = () => store.touch();
  document.addEventListener('visibilitychange', tick);
  globalThis.addEventListener('online', tick);
  globalThis.addEventListener('offline', offline);
  const id = setInterval(tick, intervalMs);
  return () => {
    document.removeEventListener('visibilitychange', tick);
    globalThis.removeEventListener('online', tick);
    globalThis.removeEventListener('offline', offline);
    clearInterval(id);
  };
}
