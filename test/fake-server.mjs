// Servidor de mentira com a mesma lógica das funções SQL artico_pull/artico_push.
export function fakeServer(validToken) {
  const rows = new Map();
  let head = 0;
  let down = false;
  const guard = (token) => {
    if (down) throw new Error('rede');
    return token === validToken ? null : { ok: false, error: 'auth' };
  };
  return {
    rows,
    setDown(v) { down = v; },
    api: {
      async pull(token, since) {
        const no = guard(token);
        if (no) return no;
        const docs = [...rows.values()].filter((r) => r.rev > since).sort((a, b) => a.rev - b.rev).slice(0, 500)
          .map((r) => ({ id: r.id, rev: r.rev, ct: r.ct, del: r.del }));
        return { ok: true, head, docs };
      },
      async push(token, docs) {
        const no = guard(token);
        if (no) return no;
        const results = [];
        for (const d of docs) {
          const cur = rows.get(d.id);
          if (cur) {
            if (cur.ct === d.ct && cur.del === !!d.del) { results.push({ id: d.id, status: 'ok', rev: cur.rev }); continue; }
            if (cur.rev !== (d.base || 0)) { results.push({ id: d.id, status: 'conflict', rev: cur.rev, ct: cur.ct, del: cur.del }); continue; }
          }
          head += 1;
          rows.set(d.id, { id: d.id, rev: head, ct: d.ct, del: !!d.del });
          results.push({ id: d.id, status: 'ok', rev: head });
        }
        return { ok: true, head, results };
      },
    },
  };
}
