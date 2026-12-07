import { useEffect, useMemo, useState } from 'react';
import { Icone } from '../../components/Icone';
import {
  aprovacaoAtual,
  aprovarCroqui3dIa,
  ErroCroqui3d,
  gerarCroqui3dIa,
  LIMIAR_CONFERENCIA,
  rasterizarSvg,
  removerAprovacaoCroqui3dIa,
  sha256Hex,
  svgDeControle,
  usoDeHoje,
  type ResultadoGeracao,
  type UsoCroqui3d,
} from './croqui3dIa';
import { resolverFoto } from '../../services/fotos';
import './modalCroqui3d.css';

/**
 * 07/12/2026 · Croqui 3D do equipamento: o desenho de CONTROLE (grátis, exato)
 * e, a pedido, a versão fotorrealista por IA — 3 por dia por usuário, só na
 * assinatura. Nada entra no documento sem o clique em "Aprovar".
 */
export default function ModalCroqui3d({ tag, onFechar }: { tag: string; onFechar: () => void }) {
  const svg = useMemo(() => svgDeControle(tag), [tag]);
  const [controle, setControle] = useState<string | null>(null);
  const [aprovada, setAprovada] = useState<string | null>(null);
  const [aprovadaValida, setAprovadaValida] = useState(false);
  const [uso, setUso] = useState<UsoCroqui3d | null>(null);
  const [gerando, setGerando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoGeracao | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  // Só leituras gratuitas ao abrir: o desenho local, a aprovação salva e o uso do dia.
  useEffect(() => {
    let vivo = true;
    if (svg) void rasterizarSvg(svg, 900).then((r) => vivo && setControle(r?.dataUrl ?? null));
    const ap = aprovacaoAtual(tag);
    if (ap && svg) {
      void sha256Hex(svg).then((h) => vivo && setAprovadaValida(h === ap.hashGeometria));
      void resolverFoto({ ref: ap.ref }).then((d) => vivo && setAprovada(d));
    }
    void usoDeHoje().then((u) => vivo && setUso(u));
    return () => {
      vivo = false;
    };
  }, [svg, tag]);

  const restantes = uso ? Math.max(0, uso.limite - uso.usadas) : null;
  const podeGerar = !!svg && !gerando && !!uso?.pode && (restantes ?? 0) > 0;

  async function gerar() {
    if (!podeGerar) return;
    setErro(null);
    setGerando(true);
    try {
      const r = await gerarCroqui3dIa(tag);
      setResultado(r);
      if (r.uso) setUso(r.uso);
      else void usoDeHoje().then(setUso);
    } catch (e) {
      setErro(e instanceof ErroCroqui3d ? e.message : 'Não foi possível gerar o croqui agora.');
      void usoDeHoje().then(setUso);
    } finally {
      setGerando(false);
    }
  }

  async function aprovar() {
    if (!resultado) return;
    setSalvando(true);
    try {
      await aprovarCroqui3dIa(tag, resultado);
      setAprovada(resultado.dataUrl);
      setAprovadaValida(true);
      setResultado(null);
    } catch {
      setErro('Não foi possível salvar a aprovação.');
    } finally {
      setSalvando(false);
    }
  }

  async function removerAprovacao() {
    setSalvando(true);
    try {
      await removerAprovacaoCroqui3dIa(tag);
      setAprovada(null);
      setAprovadaValida(false);
    } finally {
      setSalvando(false);
    }
  }

  const nota = resultado?.conferencia ?? null;
  const notaBoa = nota !== null && nota >= LIMIAR_CONFERENCIA;

  return (
    <div className="fj-modal-overlay">
      <div className="fj-modal-box c3d-box" role="dialog" aria-modal="true" aria-labelledby="c3d-titulo">
        <div className="fj-modal-head">
          <h2 id="c3d-titulo" className="c3d-titulo">Croqui 3D — {tag}</h2>
          <button type="button" className="fj-modal-close" onClick={onFechar} aria-label="Fechar">
            <Icone nome="x" tam={18} />
          </button>
        </div>

        <div className="c3d-corpo">
          {!svg ? (
            <p className="c3d-aviso">
              Salve o <b>Croqui 2D do Equipamento</b> primeiro: o croqui 3D sai das mesmas medidas, tampos e bocais.
            </p>
          ) : (
            <>
              <p className="c3d-desc">
                O <b>desenho de base</b> é gerado das medidas do croqui 2D e já entra no relatório e no prontuário. A
                versão por IA só dá acabamento realista a ele — a geometria é conferida automaticamente e só entra nos
                documentos depois que você aprovar.
              </p>

              <div className={`c3d-grade${resultado ? ' tres' : ''}`}>
                <figure className="c3d-fig">
                  {controle ? <img src={controle} alt="Desenho de base gerado das medidas" /> : <div className="c3d-vazio">Preparando…</div>}
                  <figcaption>Desenho de base (medidas exatas)</figcaption>
                </figure>
                <figure className="c3d-fig">
                  {aprovada ? (
                    <img src={aprovada} alt="Croqui 3D aprovado" />
                  ) : (
                    <div className="c3d-vazio">Nenhum croqui por IA aprovado</div>
                  )}
                  <figcaption>
                    {aprovada
                      ? aprovadaValida
                        ? 'Aprovado — usado nos documentos'
                        : 'Aprovado para uma geometria antiga — os documentos usam o desenho de base'
                      : 'Documentos usam o desenho de base'}
                  </figcaption>
                </figure>
                {resultado && (
                  <figure className="c3d-fig c3d-novo">
                    <img src={resultado.dataUrl} alt="Croqui 3D gerado por IA" />
                    <figcaption>
                      Novo (IA){resultado.cache ? ' — reaproveitado, sem custo' : ''}
                      <span className={`c3d-selo ${nota === null ? 'neutro' : notaBoa ? 'ok' : 'crit'}`}>
                        {nota === null
                          ? 'Conferência indisponível'
                          : notaBoa
                            ? `Geometria confere (${Math.round(nota * 100)}%)`
                            : `Geometria divergente (${Math.round(nota * 100)}%) — não recomendado aprovar`}
                      </span>
                    </figcaption>
                  </figure>
                )}
              </div>

              {erro && <p className="c3d-erro" role="alert">{erro}</p>}

              <div className="c3d-rodape">
                <span className="c3d-uso">
                  {uso === null
                    ? 'Consultando limite…'
                    : !uso.pode
                      ? 'Croqui 3D por IA disponível só na assinatura.'
                      : `Gerações por IA hoje: ${uso.usadas} de ${uso.limite}`}
                </span>
                <div className="c3d-acoes">
                  {aprovada && !resultado && (
                    <button type="button" className="btn-secundario" onClick={removerAprovacao} disabled={salvando}>
                      Usar só o desenho de base
                    </button>
                  )}
                  {resultado && (
                    <>
                      <button type="button" className="btn-secundario" onClick={() => setResultado(null)} disabled={salvando}>
                        Descartar
                      </button>
                      <button type="button" className="btn-primario" onClick={aprovar} disabled={salvando}>
                        Aprovar para os documentos
                      </button>
                    </>
                  )}
                  {!resultado && (
                    <button type="button" className="btn-primario" onClick={gerar} disabled={!podeGerar} aria-busy={gerando}>
                      {gerando ? 'Gerando… (até 1 min)' : aprovada ? 'Gerar novamente com IA' : 'Gerar com IA'}
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
