// Conquistas: cartela de selos a partir de meta.wishes; cada selo é um tick/wish~<id>.
import { h, icon, empty, bar, field, toast } from '../ui.js';
import * as time from '../time.js';

function wishTick(store, id) {
  return store.get(`tick/wish~${id}`);
}

export function wishProgress(store, meta) {
  const wishes = (Array.isArray(meta.wishes) ? meta.wishes : []).filter((w) => w && w.id);
  const done = wishes.filter((w) => { const t = wishTick(store, w.id); return t && t.done; }).length;
  return { wishes, done };
}

export default function conquistasView(ctx) {
  const { store, meta, state: st } = ctx;
  const { wishes, done } = wishProgress(store, meta);
  if (!wishes.length) return { title: 'Conquistas', back: '#/mais', node: empty('A lista de desejos ainda não chegou neste aparelho.') };

  const put = (id, body) => store.put(`tick/wish~${id}`, body).catch((err) => {
    console.error(err);
    toast('Não deu para gravar');
  });

  const toggle = (w) => {
    const cur = wishTick(store, w.id) || {};
    const body = { done: !cur.done, ...ctx.stamp() };
    if (cur.note) body.note = cur.note;
    put(w.id, body);
    if (!cur.done) toast('Selo carimbado');
  };

  const saveNote = async (e) => {
    e.preventDefault();
    const cur = wishTick(store, st.noteFor) || {};
    const body = { done: Boolean(cur.done), by: cur.by || ctx.me, at: cur.at || new Date().toISOString() };
    const note = String(st.note || '').trim();
    if (note) body.note = note;
    await put(st.noteFor, body);
    st.noteFor = null;
    ctx.rerender();
  };

  const editing = st.noteFor ? wishes.find((w) => w.id === st.noteFor) : null;

  const node = h('div', { class: 'stack' },
    h('div', { class: 'card' },
      h('p', { class: 'progress-line' }, h('span', null, h('b', null, `${done} de ${wishes.length}`), ' selos carimbados')),
      bar(done / wishes.length, 'ok')),
    h('ul', { class: 'stamps' }, wishes.map((w) => {
      const t = wishTick(store, w.id) || {};
      const isDone = Boolean(t.done);
      const day = isDone && t.at ? time.fmtDayMonth(time.partsIn(time.deviceTz(), t.at).ymd) : '';
      return h('li', { class: 'stamp' },
        h('button', {
          type: 'button', class: 'stamp-btn', id: `wish-${w.id}`, 'aria-pressed': isDone ? 'true' : 'false',
          onclick: () => toggle(w),
        }, h('span', { class: 'seal' }, icon(isDone ? 'check' : 'star', 24)), h('span', null, w.label || w.id)),
        isDone
          ? h('p', { class: 'by' }, [t.by ? ctx.nameOf(t.by) : null, day].filter(Boolean).join(' · '))
          : null,
        isDone && t.note ? h('p', { class: 'by' }, `"${t.note}"`) : null,
        isDone
          ? h('button', {
            type: 'button', class: 'link-btn small', id: `wish-note-${w.id}`,
            onclick: () => { st.noteFor = w.id; st.note = t.note || ''; ctx.rerender(); document.getElementById('fld-note')?.focus(); },
          }, t.note ? 'Editar nota' : 'Adicionar nota')
          : null);
    })),
    editing
      ? h('form', { class: 'form card', novalidate: true, onsubmit: saveNote },
        field(st, 'note', { label: `Nota para "${editing.label || editing.id}"`, autocomplete: 'off', maxlength: 140 }),
        h('div', { class: 'btn-row' },
          h('button', { type: 'submit', class: 'btn primary', id: 'wish-note-save' }, 'Salvar nota'),
          h('button', { type: 'button', class: 'btn', id: 'wish-note-cancel', onclick: () => { st.noteFor = null; ctx.rerender(); } }, 'Cancelar')))
      : null);

  return { title: 'Conquistas', back: '#/mais', node };
}
