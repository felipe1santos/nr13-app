import { useEffect, useState } from 'react';
import { Icone } from '../../components/Icone';
import type { DadosCalibracao } from '../calibracoes/tipos';
import ListaCertificados from './ListaCertificados';
import { carregarCalibracoes, idsNoDocumento, rotuloCertificado, sugestaoAtualizada } from './certificadosDoRelatorio';
import './modalFinalizar.css';

/** Trocar os certificados de calibração de um RASCUNHO. Abre com a versão atual de cada um já marcada. */
export default function ModalCertificadosRelatorio({
  tag,
  documentos,
  snapshot,
  aoFechar,
  aoAplicar,
}: {
  tag: string;
  documentos: string[];
  /** `meta.certCalibracoes`: dá nome ao certificado que não está mais na lista. */
  snapshot?: Record<string, unknown>;
  aoFechar: () => void;
  aoAplicar: (ids: string[], cals: DadosCalibracao[]) => Promise<void>;
}) {
  const [cals, setCals] = useState<DadosCalibracao[] | null>(null);
  const [marcados, setMarcados] = useState<string[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');

  useEffect(() => {
    let vivo = true;
    void carregarCalibracoes(tag).then((l) => {
      if (!vivo) return;
      setCals(l);
      setMarcados(sugestaoAtualizada(idsNoDocumento(documentos), l));
    });
    return () => {
      vivo = false;
    };
    // só na abertura: trocar a lista com o modal aberto desfaria o que o usuário marcou
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tag]);

  const extras = idsNoDocumento(documentos)
    .filter((id) => cals && !cals.some((c) => c.id === id))
    .map((id) => ({ id, rotulo: snapshot?.[id] ? rotuloCertificado(snapshot[id] as DadosCalibracao) : id }));

  async function aplicar() {
    if (!cals) return;
    setOcupado(true);
    setErro('');
    try {
      await aoAplicar(marcados, cals);
    } catch (e) {
      setErro(`Não foi possível trocar: ${e instanceof Error ? e.message : String(e)}`);
      setOcupado(false);
    }
  }

  return (
    // O fundo não fecha: há escolha feita. Ver `modaisComEdicao.test.ts`.
    <div className="fj-modal-overlay" role="dialog" aria-modal="true" aria-label="Certificados do relatório">
      <div className="fj-modal-box mf-box">
        <div className="fj-modal-head">
          <div>
            <div className="fj-eyebrow">Certificados do relatório</div>
            <h2>Quais certificados entram?</h2>
          </div>
          {!ocupado && (
            <button type="button" className="fj-modal-close" onClick={aoFechar} aria-label="Fechar">
              <Icone nome="x" tam={15} />
            </button>
          )}
        </div>
        <div className="mf-corpo">
          {cals === null ? (
            <p className="wz-vazio">Carregando certificados…</p>
          ) : (
            <ListaCertificados cals={cals} extras={extras} marcados={marcados} desabilitado={ocupado} aoMudar={setMarcados} />
          )}
          <p className="mf-nota">O quadro de instrumentos do checklist não muda aqui: ele é preenchido na inspeção.</p>
          {erro && <div className="mf-erro" role="alert">{erro}</div>}
        </div>
        <div className="mf-acoes">
          <button type="button" className="fj-btn fj-btn-ghost" onClick={aoFechar} disabled={ocupado}>Cancelar</button>
          <button type="button" className="fj-btn fj-btn-primary" onClick={() => void aplicar()} disabled={ocupado || !cals}>
            {ocupado ? 'Aplicando…' : `Usar ${marcados.length} certificado${marcados.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
}
