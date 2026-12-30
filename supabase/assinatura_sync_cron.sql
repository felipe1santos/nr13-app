-- Conferência diária com o Asaas (06:10 de São Paulo). Rodar DEPOIS de publicar a Edge asaas_sync.
-- A Edge aceita UMA execução automática por dia (reserva a data em asaas_eventos antes de chamar
-- o Asaas) e no máximo 50 assinaturas: chamar de novo no mesmo dia não faz nada.
do $$
begin
  perform cron.unschedule('asaas-sync-diario');
exception when others then null;
end $$;
select cron.schedule('asaas-sync-diario', '10 9 * * *', $$
  select net.http_post(
    url := 'https://qqsesrntfvmdxqxrfvmw.supabase.co/functions/v1/asaas_sync',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{"acao":"diario"}'::jsonb
  );
$$);
