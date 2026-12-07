// Formulário da assinatura (Asaas): plano + dados de cobrança. Sem login também pede e-mail e senha
// da conta que será criada (ou da conta que já existe, para quem está vencido e quer pagar).
// Uma chamada por clique em "Gerar fatura"; botão travado enquanto espera.
import { useState } from 'react';
import { assinarAsaas, formatarCelular, formatarDocumento, PLANOS_ASAAS, type PlanoAsaas } from '../services/asaas';
import './form-assinatura.css';

export default function FormAssinaturaAsaas({
  logado,
  emailInicial = '',
  onFatura,
}: {
  logado: boolean;
  emailInicial?: string;
  onFatura: (url: string, email: string) => void;
}) {
  const [plano, setPlano] = useState<PlanoAsaas>('mensal');
  const [nome, setNome] = useState('');
  const [empresa, setEmpresa] = useState('');
  const [email, setEmail] = useState(emailInicial);
  const [celular, setCelular] = useState('');
  const [documento, setDocumento] = useState('');
  const [senha, setSenha] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (enviando) return;
    setErro(null);
    if (!logado && senha !== confirmar) return setErro('A confirmação não confere com a senha.');
    setEnviando(true);
    const r = await assinarAsaas({
      plano, nome, celular, documento, empresa: empresa || undefined,
      ...(logado ? {} : { email: email.trim().toLowerCase(), senha }),
    });
    setEnviando(false);
    if (r.erro || !r.faturaUrl) return setErro(r.erro ?? 'Não foi possível gerar a fatura.');
    onFatura(r.faturaUrl, email.trim().toLowerCase());
  }

  return (
    <form className="fa-form" onSubmit={enviar}>
      <div className="fa-planos" role="radiogroup" aria-label="Plano">
        {(Object.keys(PLANOS_ASAAS) as PlanoAsaas[]).map((p) => (
          <button key={p} type="button" role="radio" aria-checked={plano === p} className={`fa-plano${plano === p ? ' ativo' : ''}`} onClick={() => setPlano(p)}>
            <span className="fa-plano-titulo">{PLANOS_ASAAS[p].titulo}</span>
            <span className="fa-plano-preco">{PLANOS_ASAAS[p].preco}</span>
            <span className="fa-plano-detalhe">{PLANOS_ASAAS[p].detalhe}</span>
          </button>
        ))}
      </div>
      <p className="fa-inclui">Acesso total, sem limite de equipamentos, clientes, inspeções ou usuários. Pix, boleto ou cartão.</p>

      <label className="fa-campo">Nome completo
        <input value={nome} onChange={(e) => setNome(e.target.value)} autoComplete="name" required minLength={3} maxLength={100} />
      </label>
      {!logado && (
        <label className="fa-campo">Empresa <span className="fa-opc">(opcional)</span>
          <input value={empresa} onChange={(e) => setEmpresa(e.target.value)} autoComplete="organization" maxLength={120} />
        </label>
      )}
      <div className="fa-dupla">
        <label className="fa-campo">Celular (WhatsApp)
          <input value={celular} onChange={(e) => setCelular(formatarCelular(e.target.value))} inputMode="tel" autoComplete="tel-national" placeholder="(27) 99999-9999" required />
        </label>
        <label className="fa-campo">CPF ou CNPJ
          <input value={documento} onChange={(e) => setDocumento(formatarDocumento(e.target.value))} inputMode="numeric" placeholder="só números" required />
        </label>
      </div>
      {!logado && (
        <>
          <label className="fa-campo">E-mail de acesso
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required maxLength={120} />
          </label>
          <div className="fa-dupla">
            <label className="fa-campo">Senha
              <input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="new-password" minLength={6} required />
            </label>
            <label className="fa-campo">Confirmar senha
              <input type="password" value={confirmar} onChange={(e) => setConfirmar(e.target.value)} autoComplete="new-password" minLength={6} required />
            </label>
          </div>
          <p className="fa-dica">Já tem conta? Use o mesmo e-mail e a senha dela.</p>
        </>
      )}
      {erro && <p className="fa-erro" role="alert">{erro}</p>}
      <button type="submit" className="fa-btn" disabled={enviando}>{enviando ? 'Gerando fatura…' : 'Gerar fatura e pagar'}</button>
      <p className="fa-seguro">Pagamento processado pelo Asaas. O acesso é liberado automaticamente assim que o pagamento é confirmado.</p>
    </form>
  );
}
