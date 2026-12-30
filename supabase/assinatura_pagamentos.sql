-- ============================================================================
-- NR-13 — Pagamentos por conta (Asaas + Kiwify) para o painel do dono. 30/12/2026
-- IDEMPOTENTE. Rodar DEPOIS de assinatura_setup.sql, painel_clientes.sql e assinatura_asaas.sql.
--
-- O painel mostrava R$ 197 para toda conta sem valor digitado, inclusive para quem pagou
-- R$ 997 no plano anual: ele não lia cobrança nenhuma. Aqui ficam o valor COBRADO, o plano,
-- a forma, as datas e quem comprou. Só acrescenta; não altera acesso de conta nenhuma.
--
-- CPF/CNPJ e celular do comprador são dado pessoal: as tabelas são fechadas para
-- anon/authenticated e a leitura só existe pela função admin_assinaturas() (is_admin()).
-- ============================================================================

alter table public.asaas_assinaturas add column if not exists comprador_nome text;
alter table public.asaas_assinaturas add column if not exists comprador_empresa text;
alter table public.asaas_assinaturas add column if not exists comprador_email text;
alter table public.asaas_assinaturas add column if not exists comprador_celular text;
alter table public.asaas_assinaturas add column if not exists comprador_documento text;
alter table public.asaas_assinaturas add column if not exists forma_pagamento text;
-- cobrança avulsa (Pix recebido sem assinatura) vinculada pelo dono
alter table public.asaas_assinaturas add column if not exists avulsa boolean not null default false;

create table if not exists public.pagamentos_assinatura (
  origem text not null check (origem in ('asaas', 'kiwify')),
  cobranca_id text not null,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  assinatura_ref text,
  plano text check (plano is null or plano in ('mensal', 'anual')),
  valor numeric(10, 2) not null check (valor >= 0),
  forma text,
  vencimento date,
  pago_em timestamptz,
  status text not null check (status in ('pago', 'pendente', 'atrasado', 'estornado', 'cancelado')),
  atualizado_em timestamptz not null default now(),
  primary key (origem, cobranca_id)
);
create index if not exists pagamentos_assinatura_profile_idx
  on public.pagamentos_assinatura (profile_id, vencimento desc);
alter table public.pagamentos_assinatura enable row level security;
revoke all on public.pagamentos_assinatura from public, anon, authenticated;
grant all on public.pagamentos_assinatura to service_role;

-- ── Histórico da Kiwify: sai dos webhooks já guardados (um pagamento por pedido pago) ──
insert into public.pagamentos_assinatura
  (origem, cobranca_id, profile_id, assinatura_ref, plano, valor, forma, vencimento, pago_em, status)
select distinct on (k.payload->>'order_id')
  'kiwify', k.payload->>'order_id', coalesce(k.profile_id, p.id), k.subscription_id,
  case when k.payload->'Subscription'->'plan'->>'frequency' = 'monthly' then 'mensal'
       when k.payload->'Subscription'->'plan'->>'frequency' in ('yearly', 'annually', 'annual') then 'anual' end,
  (k.payload->'Commissions'->>'charge_amount')::numeric / 100,
  k.payload->>'payment_method', k.recebido_em::date, k.recebido_em, 'pago'
from public.kiwify_eventos k
left join public.profiles p on lower(p.email) = lower(k.email)
where k.payload->>'webhook_event_type' in ('order_approved', 'subscription_renewed')
  and k.payload->>'order_status' = 'paid'
  and k.payload->>'order_id' is not null
  and k.payload->'Commissions'->>'charge_amount' ~ '^[0-9]+$'
  and coalesce(k.profile_id, p.id) is not null
order by k.payload->>'order_id', k.recebido_em
on conflict (origem, cobranca_id) do nothing;

-- ── O que o painel lê: a assinatura VIGENTE de cada conta + os últimos pagamentos ──
create or replace function public.admin_assinaturas() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  return (
    with asaas as (
      select a.profile_id, 'asaas'::text as origem, a.plano, a.valor, a.forma_pagamento as forma,
             a.status, a.avulsa, a.proximo_vencimento, a.pago_em, a.criado_em as quando,
             jsonb_build_object('nome', a.comprador_nome, 'empresa', a.comprador_empresa,
               'email', a.comprador_email, 'celular', a.comprador_celular,
               'documento', a.comprador_documento) as comprador
      from asaas_assinaturas a
    ),
    kiwify as (
      select distinct on (coalesce(k.profile_id, p.id))
             coalesce(k.profile_id, p.id) as profile_id, 'kiwify'::text as origem,
             case when k.payload->'Subscription'->'plan'->>'frequency' = 'monthly' then 'mensal' else 'anual' end as plano,
             (k.payload->'Commissions'->>'charge_amount')::numeric / 100 as valor,
             k.payload->>'payment_method' as forma,
             case k.payload->>'webhook_event_type'
               when 'subscription_late' then 'atrasada'
               when 'subscription_canceled' then 'cancelada'
               when 'order_refunded' then 'cancelada'
               when 'chargeback' then 'cancelada'
               else 'ativa' end as status,
             false as avulsa,
             (k.payload->'Subscription'->'customer_access'->>'access_until')::timestamptz::date as proximo_vencimento,
             (select max(g.pago_em) from pagamentos_assinatura g
               where g.origem = 'kiwify' and g.profile_id = coalesce(k.profile_id, p.id)) as pago_em,
             k.recebido_em as quando,
             jsonb_build_object('nome', k.payload->'Customer'->>'full_name', 'empresa', null,
               'email', k.payload->'Customer'->>'email', 'celular', k.payload->'Customer'->>'mobile',
               'documento', coalesce(k.payload->'Customer'->>'cnpj', k.payload->'Customer'->>'CPF')) as comprador
      from kiwify_eventos k
      left join profiles p on lower(p.email) = lower(k.email)
      where k.payload ? 'Subscription' and coalesce(k.profile_id, p.id) is not null
        and k.payload->'Commissions'->>'charge_amount' ~ '^[0-9]+$'
      order by coalesce(k.profile_id, p.id), k.recebido_em desc
    ),
    vigente as (
      select distinct on (t.profile_id) t.*
      from (select * from asaas union all select * from kiwify) t
      -- em vigor antes de encerrada; paga antes de nunca paga; a mais nova por último
      order by t.profile_id, (t.status in ('ativa', 'atrasada') and t.pago_em is not null) desc,
               (t.pago_em is not null) desc, t.quando desc
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'profile_id', v.profile_id, 'origem', v.origem, 'plano', v.plano, 'valor', v.valor,
      'forma', v.forma, 'status', v.status, 'avulsa', v.avulsa,
      'proximo_vencimento', v.proximo_vencimento, 'pago_em', v.pago_em, 'comprador', v.comprador,
      'pagamentos', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
          select g.origem, g.valor, g.plano, g.forma, g.vencimento, g.pago_em, g.status
          from pagamentos_assinatura g where g.profile_id = v.profile_id
          order by coalesce(g.vencimento, g.pago_em::date) desc limit 24) x)
    )), '[]'::jsonb)
    from vigente v
  );
end $$;
revoke execute on function public.admin_assinaturas() from public, anon;
grant execute on function public.admin_assinaturas() to authenticated;
