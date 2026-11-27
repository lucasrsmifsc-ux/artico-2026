-- Ártico 2026: armazenamento cifrado de ponta a ponta para o app da viagem.
-- O servidor só guarda texto cifrado. Nada aqui toca as tabelas de public.

create schema if not exists artico;
revoke all on schema artico from public, anon, authenticated;

create table if not exists artico.trips (
  id          text primary key check (id ~ '^[a-z0-9-]{3,32}$'),
  token_hash  bytea not null,
  head_rev    bigint not null default 0,
  created_at  timestamptz not null default now()
);

create table if not exists artico.docs (
  trip_id     text not null references artico.trips(id) on delete cascade,
  doc_id      text not null check (doc_id ~ '^[a-z]{2,8}/[A-Za-z0-9._~-]{1,80}$'),
  rev         bigint not null,
  ct          text not null check (length(ct) <= 60000),
  deleted     boolean not null default false,
  updated_at  timestamptz not null default now(),
  primary key (trip_id, doc_id)
);
create index if not exists docs_trip_rev on artico.docs (trip_id, rev);

create table if not exists artico.auth_fail (
  id  bigserial primary key,
  ip  text not null,
  at  timestamptz not null default now()
);
create index if not exists auth_fail_ip_at on artico.auth_fail (ip, at);

alter table artico.trips     enable row level security;
alter table artico.docs      enable row level security;
alter table artico.auth_fail enable row level security;
revoke all on all tables    in schema artico from public, anon, authenticated;
revoke all on all sequences in schema artico from public, anon, authenticated;

-- Confere o token. Devolve 'ok', 'auth' ou 'locked'. Nunca lança erro,
-- para que o registro da tentativa falha não seja desfeito.
create or replace function artico.check_token(p_trip text, p_token text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_headers text := nullif(current_setting('request.headers', true), '');
  v_ip      text;
  v_fails   int;
  v_hash    bytea;
begin
  begin
    v_ip := trim(split_part(coalesce(v_headers::json ->> 'x-forwarded-for', ''), ',', 1));
  exception when others then
    v_ip := '';
  end;
  if v_ip is null or v_ip = '' then v_ip := 'desconhecido'; end if;

  select count(*) into v_fails
    from artico.auth_fail
   where ip = v_ip and at > now() - interval '15 minutes';
  if v_fails >= 10 then
    return 'locked';
  end if;

  if p_trip is not null and p_token is not null and p_token ~ '^[0-9a-f]{64}$' then
    select token_hash into v_hash from artico.trips where id = p_trip;
    if v_hash is not null and v_hash = sha256(decode(p_token, 'hex')) then
      return 'ok';
    end if;
  end if;

  insert into artico.auth_fail (ip) values (v_ip);
  delete from artico.auth_fail where at < now() - interval '1 day';
  return 'auth';
end;
$$;

-- Lê documentos com revisão maior que p_since (até 500 por chamada).
create or replace function public.artico_pull(p_trip text, p_token text, p_since bigint default 0)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_check text;
  v_head  bigint;
  v_docs  jsonb;
begin
  v_check := artico.check_token(p_trip, p_token);
  if v_check <> 'ok' then
    return jsonb_build_object('ok', false, 'error', v_check);
  end if;

  select head_rev into v_head from artico.trips where id = p_trip;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', d.doc_id, 'rev', d.rev, 'ct', d.ct, 'del', d.deleted) order by d.rev), '[]'::jsonb)
    into v_docs
    from (select doc_id, rev, ct, deleted
            from artico.docs
           where trip_id = p_trip and rev > coalesce(p_since, 0)
           order by rev
           limit 500) d;

  return jsonb_build_object('ok', true, 'head', v_head, 'docs', v_docs);
end;
$$;

-- Grava documentos. Cada item: {id, base, ct, del}. 'base' é a revisão que o
-- cliente tinha; se o servidor tiver outra, devolve conflito com o conteúdo atual.
-- A linha da viagem fica travada durante a gravação, então as revisões são
-- confirmadas na ordem e nenhum cliente pula uma.
create or replace function public.artico_push(p_trip text, p_token text, p_docs jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_check   text;
  v_head    bigint;
  v_count   int;
  v_item    jsonb;
  v_id      text;
  v_ct      text;
  v_del     boolean;
  v_base    bigint;
  v_cur_rev bigint;
  v_cur_ct  text;
  v_cur_del boolean;
  v_results jsonb := '[]'::jsonb;
begin
  v_check := artico.check_token(p_trip, p_token);
  if v_check <> 'ok' then
    return jsonb_build_object('ok', false, 'error', v_check);
  end if;

  if p_docs is null or jsonb_typeof(p_docs) <> 'array' or jsonb_array_length(p_docs) > 100 then
    return jsonb_build_object('ok', false, 'error', 'bad_request');
  end if;

  select head_rev into v_head from artico.trips where id = p_trip for update;
  select count(*) into v_count from artico.docs where trip_id = p_trip;

  for v_item in select value from jsonb_array_elements(p_docs)
  loop
    v_id   := v_item ->> 'id';
    v_ct   := v_item ->> 'ct';
    v_del  := coalesce(v_item -> 'del' = 'true'::jsonb, false);
    v_base := case when jsonb_typeof(v_item -> 'base') = 'number'
                   then floor((v_item ->> 'base')::numeric)::bigint else 0 end;

    if v_id is null or v_id !~ '^[a-z]{2,8}/[A-Za-z0-9._~-]{1,80}$'
       or v_ct is null or length(v_ct) > 60000 then
      v_results := v_results || jsonb_build_object('id', v_id, 'status', 'invalid');
      continue;
    end if;

    select rev, ct, deleted into v_cur_rev, v_cur_ct, v_cur_del
      from artico.docs where trip_id = p_trip and doc_id = v_id;

    if found then
      if v_cur_ct = v_ct and v_cur_del = v_del then
        -- reenvio do mesmo conteúdo: nada a fazer
        v_results := v_results || jsonb_build_object('id', v_id, 'status', 'ok', 'rev', v_cur_rev);
        continue;
      end if;
      if v_cur_rev <> v_base then
        v_results := v_results || jsonb_build_object(
          'id', v_id, 'status', 'conflict', 'rev', v_cur_rev, 'ct', v_cur_ct, 'del', v_cur_del);
        continue;
      end if;
      v_head := v_head + 1;
      update artico.docs
         set rev = v_head, ct = v_ct, deleted = v_del, updated_at = now()
       where trip_id = p_trip and doc_id = v_id;
    else
      if v_count >= 5000 then
        v_results := v_results || jsonb_build_object('id', v_id, 'status', 'full');
        continue;
      end if;
      v_head  := v_head + 1;
      v_count := v_count + 1;
      insert into artico.docs (trip_id, doc_id, rev, ct, deleted)
      values (p_trip, v_id, v_head, v_ct, v_del);
    end if;

    v_results := v_results || jsonb_build_object('id', v_id, 'status', 'ok', 'rev', v_head);
  end loop;

  update artico.trips set head_rev = v_head where id = p_trip;
  return jsonb_build_object('ok', true, 'head', v_head, 'results', v_results);
end;
$$;

revoke execute on function artico.check_token(text, text)           from public, anon, authenticated;
revoke execute on function public.artico_pull(text, text, bigint)   from public, anon, authenticated;
revoke execute on function public.artico_push(text, text, jsonb)    from public, anon, authenticated;
grant  execute on function public.artico_pull(text, text, bigint)   to anon, authenticated;
grant  execute on function public.artico_push(text, text, jsonb)    to anon, authenticated;

-- O app usa só a chave publicável (papel anon); usuários autenticados não precisam.
revoke execute on function public.artico_pull(text, text, bigint) from authenticated;
revoke execute on function public.artico_push(text, text, jsonb)  from authenticated;
