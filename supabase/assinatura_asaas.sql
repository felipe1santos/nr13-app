-- ============================================================================
-- NR-13 — Assinatura pelo Asaas (07/12/2026). IDEMPOTENTE. Rodar no SQL Editor.
--
-- Pedido do dono: botão na tela de login para assinar e pagar sozinho (Pix, boleto ou
-- cartão), acesso liberado só depois do pagamento confirmado, e acesso retirado quando o
-- pagamento atrasar. Mesmo modelo da Menuzia (C:\projetos\cardapio, docs/ASSINATURA-ASAAS.md)
-- e a MESMA conta Asaas: o webhook do NR13 ignora cobranças que não são dele (e o da
-- Menuzia ignora as do NR13), porque cada um só conhece as assinaturas da própria tabela.
--
-- O estado de acesso continua nas colunas que o sistema já usa (assinatura_setup.sql):
-- profiles.assinatura_status / assinatura_ate / plano / acesso_expira_em / ativo.
-- Estas tabelas só guardam o vínculo com o Asaas e a idempotência do webhook.
-- Funções: supabase/functions/asaas_assinar e supabase/functions/asaas_webhook.
-- ============================================================================

-- ── 1. Assinatura no Asaas (uma linha por cobrança recorrente criada) ───────────
create table if not exists public.asaas_assinaturas (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade, -- conta MESTRE (org)
  plano text not null check (plano in ('mensal', 'anual')),
  valor numeric(10, 2) not null check (valor > 0),
  asaas_cliente_id text,
  asaas_assinatura_id text unique,
  status text not null default 'aguardando' check (status in ('aguardando', 'ativa', 'atrasada', 'cancelada')),
  fatura_url text,
  ultima_cobranca_id text,
  proximo_vencimento date,
  pago_em timestamptz,
  ip text,
  conta_nova boolean not null default false, -- criada pelo botão do login (sem conta antes)
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists asaas_assinaturas_profile_idx on public.asaas_assinaturas (profile_id, criado_em desc);
create index if not exists asaas_assinaturas_ip_idx on public.asaas_assinaturas (ip, criado_em desc);
alter table public.asaas_assinaturas enable row level security;
revoke all on public.asaas_assinaturas from anon, authenticated;
grant all on public.asaas_assinaturas to service_role;

-- ── 2. Eventos do webhook (idempotência: o id do evento do Asaas é a chave) ─────
create table if not exists public.asaas_eventos (
  id text primary key,
  evento text not null,
  cobranca_id text,
  assinatura_id text,
  resultado text,
  recebido_em timestamptz not null default now()
);
alter table public.asaas_eventos enable row level security;
revoke all on public.asaas_eventos from anon, authenticated;
grant all on public.asaas_eventos to service_role;

-- ── 3. O que a própria conta pode ver: situação e link da última fatura ─────────
-- Usado no login (conta que ainda não pagou) e na barra de assinatura.
create or replace function public.minha_assinatura_asaas()
returns table (plano text, status text, fatura_url text, proximo_vencimento date)
language sql stable security definer set search_path = public as $$
  select a.plano, a.status, a.fatura_url, a.proximo_vencimento
  from asaas_assinaturas a
  where a.profile_id = (select coalesce(p.org_id, p.id) from profiles p where p.id = auth.uid())
  order by a.criado_em desc
  limit 1
$$;
revoke execute on function public.minha_assinatura_asaas() from public, anon;
grant execute on function public.minha_assinatura_asaas() to authenticated;

-- ── 4. Link do checkout antigo (Kiwify) deixa de ser usado pela tela ────────────
-- Assinantes antigos da Kiwify continuam valendo pelo kiwify_webhook até migrarem.
