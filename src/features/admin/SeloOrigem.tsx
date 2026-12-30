import type { OrigemAssinatura } from './assinaturaConta';

const NOME: Record<OrigemAssinatura, string> = { asaas: 'Asaas', kiwify: 'Kiwify' };

/** De onde vem o pagamento, ao lado da tag. Desenhos próprios: nada é carregado de fora. */
export function SeloOrigem({ origem }: { origem: OrigemAssinatura }) {
  const rotulo = `Pago pelo ${NOME[origem]}`.replace('pelo Kiwify', 'pela Kiwify');
  return (
    <svg className={`adm-selo-origem ${origem}`} viewBox="0 0 24 24" width="20" height="20" role="img" aria-label={rotulo}>
      <title>{rotulo}</title>
      <rect width="24" height="24" rx="5" />
      {origem === 'asaas' ? (
        <path d="M4.5 17.5 10 6.5h4l5.5 11M8.2 17.5c1-3.6 6.6-3.6 7.6 0" />
      ) : (
        <path d="M8 6v12M16.5 6 8.5 12l8 6" />
      )}
    </svg>
  );
}
