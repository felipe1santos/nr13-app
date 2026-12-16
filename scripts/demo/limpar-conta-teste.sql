-- 15/12/2026 · Limpeza da conta de DEMONSTRAÇÃO teste@gmail.com (org 99f642d3…),
-- a pedido do dono: apagar os documentos de teste e manter só os cadastros da
-- empresa (Meus dados, equipe, padrões de calibração válidos, preferências).
--
-- Por TOMBSTONE (valor null + versão+1 + deletado_em + app_storage_excluidos),
-- igual ao `del` de aplicar_mutacao_storage: os aparelhos apagam o cache local
-- na próxima sincronização (a v2 nunca apaga por ausência). Os PDFs emitidos no
-- bucket ficam (pasta imutável). Backup: Documents/nr13-backups/.
begin;
set local nr13.manutencao = '1';

with alvo as (
  select chave from public.app_storage
   where org_id = '99f642d3-6efd-446d-9e76-d234ad8d211c'
     and deletado_em is null
     and chave not in ('nr13_minha_empresa','nr13_lista_phs','nr13_modelo_relatorio','nr13_motor_pdf',
                       'nr13_motor_prontuario','nr13_uso_contadores','nr13_predef_recomendacoes','nr13_predef_relatorio',
                       'nr13_rastreab_bd5d8ce6-c7fc-4316-bb58-b945f03299a2','nr13_rastreab_7edb3a40-0136-4848-9ab2-2c08320f26b7')
     and chave not like 'nr13_permissoes_%'
), feito as (
  update public.app_storage s
     set valor = null, versao = s.versao + 1, deletado_em = now(), atualizado_em = now()
    from alvo
   where s.org_id = '99f642d3-6efd-446d-9e76-d234ad8d211c' and s.chave = alvo.chave
  returning s.org_id, s.chave, s.versao
)
insert into public.app_storage_excluidos (org_id, chave, versao_final)
select org_id, chave, versao from feito
on conflict (org_id, chave) do update
  set versao_final = greatest(public.app_storage_excluidos.versao_final, excluded.versao_final),
      excluido_em = now();

select public.reparar_divergencias('99f642d3-6efd-446d-9e76-d234ad8d211c', 1000) as reparo;
select public.auditar_projecao('99f642d3-6efd-446d-9e76-d234ad8d211c') as auditoria;
select count(*) filter (where deletado_em is null) vivas, count(*) total
  from public.app_storage where org_id = '99f642d3-6efd-446d-9e76-d234ad8d211c';
commit;
