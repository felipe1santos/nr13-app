// Botão "Assinar o Sistema NR13" da tela de login: plano + cadastro → fatura do Asaas.
// A conta nasce inativa e libera sozinha quando o pagamento é confirmado (asaas_webhook).
import { useState } from 'react';
import FormAssinaturaAsaas from './FormAssinaturaAsaas';

export default function ModalAssinarLogin({ aberto, emailInicial, onFechar }: { aberto: boolean; emailInicial?: string; onFechar: () => void }) {
  const [fatura, setFatura] = useState<{ url: string; email: string } | null>(null);
  if (!aberto) return null;
  const fechar = () => { setFatura(null); onFechar(); };
  return (
    <div className="fa-modal-fundo" role="dialog" aria-modal="true" aria-labelledby="fa-titulo" onClick={fechar}>
      <div className="fa-modal" onClick={(e) => e.stopPropagation()}>
        <div className="fa-modal-topo">
          <div>
            <h3 id="fa-titulo">{fatura ? 'Fatura pronta' : 'Assinar o Sistema NR13'}</h3>
            {!fatura && <p className="fa-modal-sub">Escolha o plano, preencha seus dados e pague por Pix, boleto ou cartão.</p>}
          </div>
          <button type="button" className="fa-fechar" aria-label="Fechar" onClick={fechar}>×</button>
        </div>
        {fatura ? (
          <div className="fa-pronto">
            <p>Abra a fatura e conclua o pagamento. Assim que ele for confirmado, o acesso é liberado sozinho.</p>
            <a className="fa-btn" href={fatura.url} target="_blank" rel="noopener noreferrer">Abrir fatura e pagar</a>
            <p className="fa-seguro">
              Depois de pagar, entre com <b>{fatura.email || 'o e-mail cadastrado'}</b> e a senha que você criou.
              Pix costuma liberar em poucos minutos; boleto em até 3 dias úteis.
            </p>
          </div>
        ) : (
          <FormAssinaturaAsaas logado={false} emailInicial={emailInicial} onFatura={(url, email) => setFatura({ url, email })} />
        )}
      </div>
    </div>
  );
}
