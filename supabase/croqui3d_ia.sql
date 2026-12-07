-- =============================================================================
-- CROQUI 3D POR IA — limite diário por USUÁRIO e cache por hash (07/12/2026)
-- Plano: docs/PLANO-CROQUI-3D-E-CERTIFICADO.md §2.3. Idempotente.
--
-- Regra nº 1 de custo: a Edge `croqui3d_gerar` RESERVA a geração aqui ANTES de
-- chamar a OpenAI; sem reserva, não chama. Erro do provedor → estorno.
--
-- Decisões do dono (07/12/2026): 3 por dia POR USUÁRIO; conta em teste (trial)
-- NÃO gera; gerar de novo CONTA. O limite mora em config_global
-- (`croqui3d_limite_dia`) e muda sem deploy.
--
-- As tabelas não têm policy nenhuma: RLS ligada e só as funções SECURITY
-- DEFINER (e o service_role da Edge) as tocam.
-- =============================================================================

insert into public.config_global (chave, valor)
  values ('croqui3d_limite_dia', '{"limite": 3}')
  on conflict (chave) do nothing;

create table if not exists public.croqui3d_uso (
  user_id   uuid not null,
  dia       date not null,
  org_id    uuid,
  contador  integer not null default 0 check (contador >= 0),
  primary key (user_id, dia)
);
alter table public.croqui3d_uso enable row level security;

create table if not exists public.croqui3d_geracoes (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  user_id       uuid not null,
  tag           text not null,
  hash_entrada  text not null,
  bucket        text not null,
  path          text not null,
  bytes         integer,
  modelo        text,
  custo_usd     numeric(10,4),
  criado_em     timestamptz not null default now()
);
create index if not exists croqui3d_geracoes_org_hash on public.croqui3d_geracoes (org_id, hash_entrada);
alter table public.croqui3d_geracoes enable row level security;

-- Dia do Brasil: o dia UTC virava às 21h e dava dois limites numa noite.
create or replace function public.croqui3d_dia() returns date
  language sql stable as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;

create or replace function public.croqui3d_limite() returns integer
  language sql stable security definer set search_path = public as $$
  select coalesce((select (valor->>'limite')::int from public.config_global where chave = 'croqui3d_limite_dia'), 3);
$$;

-- Quem pode gerar: assinatura em dia (NÃO trial), acesso vigente, e não é login de cliente.
create or replace function public.croqui3d_pode_gerar() returns boolean
  language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and public.assinatura_status_org() in ('ativa','graca','cancelada_no_prazo')
     and public.acesso_vigente()
     and coalesce((select p.papel from public.profiles p where p.id = auth.uid()), '') <> 'cliente';
$$;

-- Uso de hoje (para a tela mostrar "1 de 3" sem gastar nada).
create or replace function public.croqui3d_uso_hoje() returns jsonb
  language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'usadas', coalesce((select u.contador from public.croqui3d_uso u
                         where u.user_id = auth.uid() and u.dia = public.croqui3d_dia()), 0),
    'limite', public.croqui3d_limite(),
    'pode',   public.croqui3d_pode_gerar()
  );
$$;

-- Reserva atômica. Devolve quantas restam DEPOIS desta; -1 = limite atingido;
-- -2 = sem permissão (trial, somente leitura, cliente).
create or replace function public.reservar_geracao_croqui3d() returns integer
  language plpgsql security definer set search_path = public as $$
declare
  v_lim int := public.croqui3d_limite();
  v_c   int;
begin
  if not public.croqui3d_pode_gerar() then return -2; end if;
  insert into public.croqui3d_uso as u (user_id, dia, org_id, contador)
    values (auth.uid(), public.croqui3d_dia(), public.org_atual(), 1)
  on conflict (user_id, dia) do update
    set contador = u.contador + 1
    where u.contador < v_lim
  returning u.contador into v_c;
  if v_c is null then return -1; end if;
  return v_lim - v_c;
end $$;

-- Estorno: o provedor falhou (não cobrou). Nunca abaixo de zero.
create or replace function public.estornar_geracao_croqui3d() returns void
  language sql security definer set search_path = public as $$
  update public.croqui3d_uso
     set contador = greatest(0, contador - 1)
   where user_id = auth.uid() and dia = public.croqui3d_dia();
$$;

revoke all on function public.croqui3d_uso_hoje()           from public, anon;
revoke all on function public.reservar_geracao_croqui3d()   from public, anon;
revoke all on function public.estornar_geracao_croqui3d()   from public, anon;
revoke all on function public.croqui3d_pode_gerar()         from public, anon;
grant execute on function public.croqui3d_uso_hoje()         to authenticated;
grant execute on function public.reservar_geracao_croqui3d() to authenticated;
grant execute on function public.estornar_geracao_croqui3d() to authenticated;
grant execute on function public.croqui3d_pode_gerar()       to authenticated;
