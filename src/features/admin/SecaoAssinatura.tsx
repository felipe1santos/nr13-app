import { useState } from 'react';
import { fmtBRL } from './painelAdmin';
import { ROTULO_SITUACAO, dataBr, rotuloForma, situacaoDaConta, textoPlano } from './assinaturaConta';
import { buscarNoAsaas, vincularAsaas, type CandidataAsaas } from './assinaturasAdminServico';
import { SeloOrigem } from './SeloOrigem';
import type { ContaCliente } from './PainelClientes';

const STATUS_PAG = { pago: 'Pago', pendente: 'A vencer', atrasado: 'Atrasado', estornado: 'Estornado', cancelado: 'Cancelado' };

/** Quem comprou, o que paga e o que já pagou; e a ligação com um pagamento feito direto no Asaas. */
export default function SecaoAssinatura({ conta, onVinculado }: { conta: ContaCliente; onVinculado: (msg: string) => void }) {
  const a = conta.assinatura ?? null;
  const sit = situacaoDaConta(conta, a);
  const [aberto, setAberto] = useState(false);
  const [termo, setTermo] = useState(conta.email ?? '');
  const [itens, setItens] = useState<CandidataAsaas[] | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function executar(f: () => Promise<void>) {
    setOcupado(true);
    setErro(null);
    try {
      await f();
    } catch (e: unknown) {
      setErro(e instanceof Error ? e.message : 'Não foi possível concluir.');
    } finally {
      setOcupado(false);
    }
  }
  const buscar = () => executar(async () => setItens(await buscarNoAsaas(termo.trim())));
  const vincular = (i: CandidataAsaas, plano?: 'mensal' | 'anual') =>
    executar(async () => {
      const { acesso } = await vincularAsaas(conta.id, i.id, plano);
      onVinculado(
        acesso
          ? `${conta.email}: pagamento ligado, acesso ${acesso.status === 'somente_leitura' ? 'encerrado em' : 'até'} ${dataBr(acesso.ate)}.`
          : `${conta.email}: pagamento ligado, acesso mantido como estava.`,
      );
    });

  const dados: [string, string | null | undefined][] = a
    ? [
        ['Comprador', a.comprador.nome],
        ['Empresa', a.comprador.empresa],
        ['E-mail da compra', a.comprador.email],
        ['Celular', a.comprador.celular],
        ['CPF/CNPJ', a.comprador.documento],
        ['Forma', rotuloForma(a.forma)],
      ]
    : [];

  return (
    <div className="adm-modal-secao">
      <span className="adm-modal-secao-rot">Assinatura</span>
      <div className="adm-ass-resumo">
        {a && <SeloOrigem origem={a.origem} />}
        <strong>{a ? textoPlano(a) : 'Nenhuma cobrança ligada'}</strong>
        <span className={`admin-badge-assinatura ${sit.cor}`}>{ROTULO_SITUACAO[sit.id]}</span>
        {sit.detalhe && <small>{sit.detalhe}</small>}
      </div>
      {a && (
        <dl className="adm-ass-dados">
          {dados.filter(([, v]) => v).map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {!!a?.pagamentos.length && (
        <table className="admin-tabela-consumo">
          <thead>
            <tr><th>Vencimento</th><th>Pago em</th><th>Valor</th><th>Forma</th><th>Situação</th></tr>
          </thead>
          <tbody>
            {a.pagamentos.map((p, i) => (
              <tr key={`${p.origem}-${p.vencimento}-${i}`}>
                <td>{dataBr(p.vencimento)}</td>
                <td>{dataBr(p.pago_em)}</td>
                <td>{fmtBRL(Number(p.valor))}</td>
                <td>{rotuloForma(p.forma)}</td>
                <td>{STATUS_PAG[p.status]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {!aberto ? (
        <button type="button" className="fj-btn" onClick={() => setAberto(true)}>Ligar pagamento do Asaas</button>
      ) : (
        <div className="adm-ass-busca">
          <form onSubmit={(e) => { e.preventDefault(); void buscar(); }}>
            <label htmlFor="adm-ass-termo">Nome ou e-mail do cliente no Asaas</label>
            <div>
              <input id="adm-ass-termo" value={termo} onChange={(e) => setTermo(e.target.value)} disabled={ocupado} />
              <button type="submit" className="fj-btn" disabled={ocupado || termo.trim().length < 3}>
                {ocupado ? 'Aguarde…' : 'Buscar'}
              </button>
            </div>
          </form>
          <small>Ligar um pagamento ajusta a validade do acesso ao que foi pago.</small>
          {itens?.length === 0 && <p>Nenhum pagamento encontrado.</p>}
          {itens?.map((i) => (
            <div key={i.id} className="adm-ass-item">
              <span>
                <strong>{i.cliente}</strong>
                {[
                  i.plano ? textoPlano({ plano: i.plano, valor: i.valor }) : `Avulsa · ${fmtBRL(i.valor)}`,
                  i.descricao,
                  i.encerrada ? 'encerrada' : dataBr(i.data),
                ].filter(Boolean).join(' · ')}
              </span>
              {i.tipo === 'assinatura' ? (
                <button type="button" className="fj-btn" disabled={ocupado || !i.plano} onClick={() => void vincular(i)}>Ligar</button>
              ) : (
                <>
                  <button type="button" className="fj-btn" disabled={ocupado} onClick={() => void vincular(i, 'mensal')}>Vale 1 mês</button>
                  <button type="button" className="fj-btn" disabled={ocupado} onClick={() => void vincular(i, 'anual')}>Vale 1 ano</button>
                </>
              )}
            </div>
          ))}
        </div>
      )}
      {erro && <p className="admin-erro" role="alert">{erro}</p>}
    </div>
  );
}
