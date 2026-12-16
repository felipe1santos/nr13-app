-- 15/12/2026 · CROQUI 3D POR IA — limite diário por ORGANIZAÇÃO (exceção).
-- Pedido do dono: liberar mais gerações SÓ para a conta de demonstração
-- (teste@gmail.com, org 99f642d3…), mantendo 3/dia para todas as outras.
-- A exceção mora em config_global.croqui3d_limite_dia.por_org (muda sem deploy).
-- Idempotente.
create or replace function public.croqui3d_limite() returns integer
  language sql stable security definer set search_path = public as $$
  select coalesce(
    (select (valor->'por_org'->>(public.org_atual()::text))::int
       from public.config_global where chave = 'croqui3d_limite_dia'),
    (select (valor->>'limite')::int from public.config_global where chave = 'croqui3d_limite_dia'),
    3);
$$;

update public.config_global
   set valor = valor || jsonb_build_object('por_org',
         coalesce(valor->'por_org', '{}'::jsonb) || '{"99f642d3-6efd-446d-9e76-d234ad8d211c": 30}'::jsonb)
 where chave = 'croqui3d_limite_dia';

select valor from public.config_global where chave = 'croqui3d_limite_dia';
