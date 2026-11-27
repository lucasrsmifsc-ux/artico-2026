// Diagnóstico: versão, conexão, sincronização, armazenamento e as ações de manutenção.
import { h, toast } from '../ui.js';
import * as time from '../time.js';
import { checkForUpdate, swEnabled } from '../sw-register.js';

let version; // undefined = não buscado; null = sem version.json (desenvolvimento); { version, builtAt }

async function loadVersion(ctx) {
  try {
    const res = await fetch('./version.json', { cache: 'no-store' });
    version = res.ok ? await res.json() : null;
  } catch {
    version = null;
  }
  ctx.refresh();
}

function isStandalone() {
  try { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch { return false; }
}

const SYNC_ERROR = {
  offline: 'sem conexão com o servidor',
  server: 'o servidor recusou ou não respondeu',
  auth: 'a senha guardada não vale mais; bloqueie este aparelho e entre de novo',
  locked: 'muitas tentativas; espere 15 minutos',
};

const UPDATE_TEXT = {
  unsupported: 'Este modo não usa atualização automática (desenvolvimento ou navegador sem suporte).',
  found: 'Versão nova encontrada. Toque em Atualizar na faixa que aparece embaixo.',
  current: 'Este aparelho já está na versão mais recente.',
  error: 'Não deu para verificar agora. Confira a internet e tente de novo.',
};

export default function diagnosticoView(ctx) {
  const { store, state: st, status: s } = ctx;
  if (version === undefined && !st.asked) { st.asked = true; loadVersion(ctx); }

  const sync = async () => {
    st.busy = 'sync';
    st.msg = null;
    ctx.rerender();
    try {
      await store.syncNow();
      if (ctx.session.demo) {
        st.msg = 'No modo demonstração nada é enviado.';
        st.busy = null;
        ctx.rerender();
        return;
      }
      const after = store.status();
      st.msg = after && after.error ? `A sincronização falhou: ${SYNC_ERROR[after.error] || after.error}.` : 'Sincronização concluída.';
    } catch (err) {
      console.error(err);
      st.msg = 'A sincronização falhou. Tente de novo com internet.';
    }
    st.busy = null;
    ctx.rerender();
  };

  const update = async () => {
    st.busy = 'update';
    st.msg = null;
    ctx.rerender();
    st.msg = UPDATE_TEXT[await checkForUpdate()] || UPDATE_TEXT.error;
    st.busy = null;
    ctx.rerender();
  };

  const setMe = async (id) => {
    try { await store.setMe(id); toast(`Este celular agora é de ${ctx.nameOf(id)}`); } catch (err) { console.error(err); toast('Não deu para trocar'); }
    ctx.rerender();
  };

  let versionText = 'verificando…';
  if (version === null) versionText = 'desenvolvimento (sem build)';
  else if (version) versionText = [version.version, version.builtAt ? `de ${time.fmtInstant(version.builtAt)}` : null].filter(Boolean).join(' ');

  let persisted = 'não informado';
  if (s.persisted === true) persisted = 'protegido (persistente)';
  else if (s.persisted === false) persisted = 'não persistente: o sistema pode limpar se faltar espaço';

  const mode = ctx.session.demo ? 'demonstração (dados inventados, nada é gravado)' : isStandalone() ? 'app instalado' : 'navegador';
  const lastSync = s.lastSyncAt
    ? `${time.fmtInstant(s.lastSyncAt)} (${time.elapsed(Date.now() - Number(new Date(s.lastSyncAt)))})`
    : 'ainda não sincronizou';

  const row = (k, v) => [h('dt', null, k), h('dd', null, v)];

  const node = h('div', { class: 'stack' },
    h('section', { class: 'card' },
      h('dl', { class: 'diag' },
        row('Versão', versionText),
        row('Modo', mode),
        row('Conexão', s.online ? 'online' : 'offline'),
        row('Última sincronização', s.syncing ? 'sincronizando agora…' : lastSync),
        row('Alterações por enviar', String(s.pending)),
        row('Armazenamento', persisted),
        s.error ? row('Erro', SYNC_ERROR[s.error] || String(s.error)) : null,
        row('Atualização automática', swEnabled ? 'ativa' : 'desligada neste modo'),
        time.isClockFixed() ? row('Relógio de teste', time.fmtInstant(ctx.now)) : null)),
    st.msg ? h('p', { class: 'card soft', role: 'status' }, st.msg) : null,
    h('div', { class: 'stack' },
      h('button', { type: 'button', class: 'btn block', id: 'diag-sync', disabled: st.busy === 'sync', onclick: sync },
        st.busy === 'sync' ? 'Sincronizando…' : 'Sincronizar agora'),
      h('button', { type: 'button', class: 'btn block', id: 'diag-update', disabled: st.busy === 'update', onclick: update },
        st.busy === 'update' ? 'Procurando…' : 'Procurar atualização')),
    h('section', { class: 'card' },
      h('h2', null, 'Quem usa este celular'),
      h('div', { class: 'chips', role: 'group', 'aria-label': 'Quem usa este celular' }, ctx.travelers.map((t) =>
        h('button', {
          type: 'button', class: 'chip', id: `me-${t.id}`, 'aria-pressed': t.id === ctx.me ? 'true' : 'false',
          onclick: () => { if (t.id !== ctx.me) setMe(t.id); },
        }, t.name)))),
    h('section', { class: 'card' },
      h('h2', null, 'Bloquear este aparelho'),
      h('p', { class: 'muted' }, 'Apaga as chaves e os dados guardados aqui. Para voltar, será preciso digitar a senha de novo, com internet.'),
      s.pending > 0
        ? h('p', { class: 'error' }, s.pending === 1 ? 'Há 1 alteração ainda não enviada; ela será perdida.' : `Há ${s.pending} alterações ainda não enviadas; elas serão perdidas.`)
        : null,
      st.confirmLock
        ? h('div', { class: 'btn-row' },
          h('button', { type: 'button', class: 'btn danger solid', id: 'diag-lock-yes', onclick: () => { ctx.lockDevice(); } }, 'Sim, bloquear'),
          h('button', { type: 'button', class: 'btn', id: 'diag-lock-no', onclick: () => { st.confirmLock = false; ctx.rerender(); } }, 'Cancelar'))
        : h('button', { type: 'button', class: 'btn danger block', id: 'diag-lock', onclick: () => { st.confirmLock = true; ctx.rerender(); } }, 'Bloquear este aparelho')));

  return { title: 'Diagnóstico', back: '#/mais', node, live: true };
}
