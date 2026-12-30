import type { DadosCalibracao } from '../calibracoes/tipos';
import { certificadosComFolha, rotuloCertificado } from './certificadosDoRelatorio';
import './modalCriarRelatorio.css';

/** As caixas de certificados, atuais primeiro. `extras` = os que já estão no documento e saíram da lista. */
export default function ListaCertificados({
  cals,
  extras = [],
  marcados,
  desabilitado,
  aoMudar,
}: {
  cals: DadosCalibracao[];
  extras?: { id: string; rotulo: string }[];
  marcados: string[];
  desabilitado?: boolean;
  aoMudar: (ids: string[]) => void;
}) {
  const linhas = [
    ...certificadosComFolha(cals).map(({ cal, atual }) => ({
      id: cal.id,
      rotulo: rotuloCertificado(cal),
      tipo: atual ? 'Atual' : 'Antigo: este instrumento já tem certificado mais novo',
    })),
    ...extras.map((e) => ({ ...e, tipo: 'Não está mais na lista deste equipamento' })),
  ];
  if (linhas.length === 0) return <p className="wz-vazio">Este equipamento não tem certificado emitido.</p>;
  return (
    <div className="wz-certs wz-certs-rola">
      {linhas.map((l) => (
        <label key={l.id} className={`wz-cert${marcados.includes(l.id) ? ' is-sel' : ''}`}>
          <input
            type="checkbox"
            checked={marcados.includes(l.id)}
            disabled={desabilitado}
            onChange={() => aoMudar(marcados.includes(l.id) ? marcados.filter((x) => x !== l.id) : [...marcados, l.id])}
          />
          <span className="wz-cert-txt">
            <span className="wz-cert-tipo">{l.tipo}</span>
            <span className="wz-cert-nome">{l.rotulo}</span>
          </span>
        </label>
      ))}
    </div>
  );
}
