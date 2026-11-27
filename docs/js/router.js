// Rotas por hash: "#/reservas/hotel-exemplo" -> { path: '/reservas/hotel-exemplo', parts: ['reservas', 'hotel-exemplo'] }.

export const DEFAULT_ROUTE = '#/hoje';

export function parseHash(hash) {
  const raw = String(hash || '').replace(/^#/, '');
  const clean = raw.split('?')[0];
  const parts = clean.split('/').filter(Boolean).map((p) => {
    try { return decodeURIComponent(p); } catch { return p; }
  });
  return { path: `/${parts.join('/')}`, parts };
}

export function currentRoute() {
  return parseHash(globalThis.location ? location.hash : '');
}

export function navigate(hash, { replace = false } = {}) {
  if (replace) {
    const url = `${location.pathname}${location.search}${hash}`;
    history.replaceState(null, '', url);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    location.hash = hash;
  }
}

/**
 * Chama onChange(route, { back }) a cada mudança de rota. `back` é verdadeiro quando a rota
 * nova é a anterior na pilha (para restaurar a rolagem). Devolve função para parar.
 */
export function startRouter(onChange) {
  const stack = [];
  const scroll = new Map();
  let last = null;

  const handle = () => {
    if (!location.hash || location.hash === '#' || location.hash === '#/') {
      history.replaceState(null, '', `${location.pathname}${location.search}${DEFAULT_ROUTE}`);
    }
    const route = currentRoute();
    if (last && last.path === route.path) return;
    if (last) scroll.set(last.path, window.scrollY);
    let back = false;
    if (stack.length >= 2 && stack[stack.length - 2] === route.path) {
      stack.pop();
      back = true;
    } else {
      stack.push(route.path);
      if (stack.length > 50) stack.shift();
    }
    last = route;
    onChange(route, { back, scrollY: back ? scroll.get(route.path) || 0 : 0 });
  };

  window.addEventListener('hashchange', handle);
  handle();
  return () => window.removeEventListener('hashchange', handle);
}
