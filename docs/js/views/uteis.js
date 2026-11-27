// Úteis: telefones, links e textos de info/uteis, mais as anotações do casal (note/*).
import { h, icon, empty, field, safeUrl, telHref, copyText, toast } from '../ui.js';
import * as time from '../time.js';

function entryRow(entry, key) {
  if (!entry) return null;
  const label = entry.label || '';
  const value = entry.value == null ? '' : String(entry.value);
  const note = entry.note ? h('span', { class: 'sub' }, entry.note) : null;

  if (entry.kind === 'tel') {
    const tel = telHref(value);
    if (tel) {
      return h('li', null, h('a', { class: 'item', href: tel },
        h('span', { class: 'lead' }, icon('phone')),
        h('span', { class: 'grow' }, h('span', { class: 'title' }, label), h('span', { class: 'sub num-wrap' }, value), note)));
    }
  }
  if (entry.kind === 'url') {
    const url = safeUrl(value);
    if (url) {
      let host = '';
      try { host = new URL(url).hostname; } catch { host = ''; }
      return h('li', null, h('a', { class: 'item', href: url, target: '_blank', rel: 'noopener noreferrer' },
        h('span', { class: 'lead' }, icon('info')),
        h('span', { class: 'grow' }, h('span', { class: 'title' }, label), h('span', { class: 'sub' }, host), note),
        h('span', { class: 'chev' }, icon('chevron', 18))));
    }
  }
  return h('li', null, h('div', { class: 'item' },
    h('span', { class: 'grow' }, h('span', { class: 'title' }, label), h('span', { class: 'sub pre' }, value), note),
    value
      ? h('button', {
        type: 'button', class: 'icon-btn', id: `util-copy-${key}`, 'aria-label': `Copiar ${label}`,
        onclick: async () => { toast((await copyText(value)) ? 'Copiado' : 'Não deu para copiar'); },
      }, icon('copy'))
      : null));
}

function notesSection(ctx) {
  const { store, state: st } = ctx;
  const notes = store.list('note/').filter((n) => n && n.text)
    .sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')));
  if (st.text == null) st.text = '';

  const add = async (e) => {
    e.preventDefault();
    const text = String(st.text || '').trim();
    if (!text) { st.error = 'Escreva a anotação.'; ctx.rerender(); return; }
    try {
      await store.put(`note/${store.newId()}`, { text, ...ctx.stamp() });
      st.text = '';
      st.error = null;
      toast('Anotado');
    } catch (err) {
      console.error(err);
      st.error = 'Não deu para gravar. Tente de novo.';
    }
    ctx.rerender();
  };

  return h('section', { class: 'stack' },
    h('h2', null, 'Anotações'),
    notes.length
      ? h('ul', { class: 'list' }, notes.map((n, i) =>
        h('li', null, h('div', { class: 'item' },
          h('span', { class: 'grow' },
            h('span', { class: 'pre' }, n.text),
            h('span', { class: 'sub' }, [n.by ? ctx.nameOf(n.by) : null, n.at ? time.fmtInstant(n.at) : null].filter(Boolean).join(' · '))),
          h('button', {
            type: 'button', class: 'icon-btn', id: `note-del-${i}`, 'aria-label': 'Apagar anotação',
            onclick: () => {
              if (st.confirm === n.id) {
                st.confirm = null;
                store.remove(n.id).then(() => toast('Anotação apagada')).catch((err) => { console.error(err); toast('Não deu para apagar'); });
              } else {
                st.confirm = n.id;
                toast('Toque de novo para apagar');
                ctx.rerender();
              }
            },
          }, icon(st.confirm === n.id ? 'check' : 'close')))))
        )
      : h('p', { class: 'muted small' }, 'Nenhuma anotação ainda. O que um escrever aparece para o outro.'),
    h('form', { class: 'form', novalidate: true, onsubmit: add },
      field(st, 'text', { label: 'Nova anotação', kind: 'textarea', maxlength: 500, rows: 2 }),
      st.error ? h('p', { class: 'error', role: 'alert' }, st.error) : null,
      h('button', { type: 'submit', class: 'btn block', id: 'note-add' }, 'Guardar anotação')));
}

export default function uteisView(ctx) {
  const info = ctx.store.get('info/uteis') || {};
  const sections = (Array.isArray(info.sections) ? info.sections : []).filter((s) => s && Array.isArray(s.entries) && s.entries.length);
  const node = h('div', { class: 'stack' },
    sections.length
      ? sections.map((s, si) => h('section', { class: 'stack' },
        s.title ? h('h2', null, s.title) : null,
        h('ul', { class: 'list' }, s.entries.map((e, ei) => entryRow(e, `${si}-${ei}`)))))
      : empty('Os contatos e links úteis ainda não chegaram neste aparelho.'),
    notesSection(ctx));
  return { title: 'Úteis', back: '#/mais', node };
}
