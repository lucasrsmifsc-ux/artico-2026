// Desbloqueio: instruções de instalação, senha da viagem e "quem usa este celular?".
import { h } from '../ui.js';

const BROWSER_KEY = 'artico.ui.browser';
const ERRORS = {
  auth: 'Senha incorreta.',
  locked: 'Muitas tentativas. Espere 15 minutos e tente de novo.',
  offline: 'Na primeira vez é preciso ter internet. Conecte e tente de novo.',
  server: 'O servidor não respondeu. Tente de novo em instantes.',
};

// Estado próprio (não depende da rota): a senha digitada sobrevive a um redesenho.
const st = { pass: '', show: false, busy: false, error: null, whoBusy: false };

function isStandalone() {
  try {
    return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  } catch {
    return false;
  }
}

function browserAllowed() {
  try { return sessionStorage.getItem(BROWSER_KEY) === '1'; } catch { return false; }
}

function mark() {
  return h('img', { class: 'mark', src: './icons/icon-192.png', alt: '', width: 84, height: 84 });
}

function installStep(ctx) {
  return h('div', { class: 'unlock stack' },
    mark(),
    h('h2', null, 'Instale o app primeiro'),
    h('p', { class: 'lede' }, 'Instalado, ele abre pelo ícone, em tela cheia e sem internet.'),
    h('div', { class: 'card' },
      h('h3', null, 'No iPhone'),
      h('ol', { class: 'steps' },
        h('li', null, 'Abra este endereço no Safari.'),
        h('li', null, 'Toque em Compartilhar (o quadrado com a seta para cima).'),
        h('li', null, 'Escolha "Adicionar à Tela de Início".'),
        h('li', null, 'Abra o app pelo ícone novo e digite a senha lá.'))),
    h('div', { class: 'card' },
      h('h3', null, 'No Android'),
      h('ol', { class: 'steps' },
        h('li', null, 'Abra este endereço no Chrome.'),
        h('li', null, 'Toque no menu de três pontos e em "Adicionar à tela inicial" ou "Instalar app".'),
        h('li', null, 'Abra o app pelo ícone novo e digite a senha lá.'))),
    h('p', { class: 'small muted center' }, 'No iPhone, o app instalado não aproveita o que foi aberto no Safari; por isso a senha é digitada depois de instalar.'),
    h('p', { class: 'center' },
      h('button', {
        type: 'button', class: 'link-btn small', id: 'unlock-browser',
        onclick: () => {
          try { sessionStorage.setItem(BROWSER_KEY, '1'); } catch { /* segue sem lembrar */ }
          st.browser = true;
          ctx.rerender();
        },
      }, 'Continuar no navegador')));
}

function passStep(ctx) {
  const input = h('input', {
    id: 'unlock-pass', class: 'input', type: st.show ? 'text' : 'password', name: 'senha',
    autocomplete: 'current-password', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false',
    enterkeyhint: 'go', required: true, disabled: st.busy,
    'aria-describedby': st.error ? 'unlock-error' : null,
    oninput: (e) => { st.pass = e.target.value; },
  });
  input.value = st.pass;

  const submit = async (e) => {
    e.preventDefault();
    if (st.busy) return;
    if (!st.pass) { st.error = 'empty'; ctx.rerender(); document.getElementById('unlock-pass')?.focus(); return; }
    st.busy = true;
    st.error = null;
    ctx.rerender();
    let res;
    try { res = await ctx.store.unlock(st.pass); } catch (err) { console.error(err); res = { ok: false, error: 'server' }; }
    st.busy = false;
    if (res && res.ok) {
      st.pass = '';
      st.error = null;
      ctx.onUnlocked();
      return;
    }
    st.error = (res && res.error) || 'server';
    ctx.rerender();
    document.getElementById('unlock-pass')?.focus();
  };

  const message = st.error === 'empty' ? 'Digite a senha.' : ERRORS[st.error] || (st.error ? ERRORS.server : null);

  return h('div', { class: 'unlock stack' },
    mark(),
    h('h2', null, 'Ártico 2026'),
    h('p', { class: 'lede' }, 'Digite a senha da viagem para abrir neste aparelho.'),
    h('form', { class: 'form card', novalidate: true, onsubmit: submit },
      // Campo de usuário fixo e invisível: ajuda o gerenciador de senhas a guardar a senha da viagem.
      h('input', { type: 'text', name: 'username', autocomplete: 'username', value: 'artico-2026', class: 'sr-only', tabindex: -1, readonly: true, 'aria-hidden': 'true' }),
      h('div', { class: 'field' },
        h('label', { for: 'unlock-pass' }, 'Senha'),
        input,
        h('label', { class: 'check', for: 'unlock-show' },
          h('input', {
            type: 'checkbox', id: 'unlock-show', checked: st.show,
            onchange: (e) => { st.show = e.target.checked; input.type = st.show ? 'text' : 'password'; },
          }),
          'Mostrar a senha')),
      message ? h('p', { class: 'error', id: 'unlock-error', role: 'alert' }, message) : null,
      h('button', { type: 'submit', class: 'btn primary block', id: 'unlock-submit', disabled: st.busy },
        st.busy ? 'Entrando…' : 'Entrar')),
    h('p', { class: 'small muted center' }, 'Os dados ficam cifrados e só abrem com a senha.'));
}

function whoStep(ctx) {
  const choose = async (id) => {
    if (st.whoBusy) return;
    st.whoBusy = true;
    try { await ctx.store.setMe(id); } catch (err) { console.error(err); }
    st.whoBusy = false;
    ctx.rerender();
  };
  return h('div', { class: 'unlock stack' },
    mark(),
    h('h2', null, 'Quem usa este celular?'),
    h('p', { class: 'lede' }, 'Serve para assinar o que você marcar e anotar. Dá para trocar depois, em Mais, Diagnóstico.'),
    h('div', { class: 'stack' }, ctx.travelers.map((t) =>
      h('button', { type: 'button', class: 'btn primary block', id: `who-${t.id}`, onclick: () => choose(t.id) }, t.name))));
}

export default function unlockView(ctx) {
  let node;
  if (ctx.session.unlocked) node = whoStep(ctx);
  else if (!isStandalone() && !browserAllowed() && !st.browser) node = installStep(ctx);
  else node = passStep(ctx);
  return { title: 'Ártico 2026', bare: true, node };
}
