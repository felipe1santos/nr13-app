// CROQUI 3D POR IA (07/12/2026) — plano: docs/PLANO-CROQUI-3D-E-CERTIFICADO.md §2.
//
// Recebe o RENDER DE CONTROLE (PNG gerado no navegador a partir do modelo do
// croqui 2D: medidas, tampos e bocais exatos) e, opcionalmente, a foto do
// equipamento. Pede à OpenAI (gpt-image, edição imagem→imagem) só o ACABAMENTO
// fotorrealista, mantendo a geometria da imagem de controle. Nada de texto nem
// cota na imagem: as cotas são das vistas 2D.
//
// REGRA Nº 1 DE CUSTO (CLAUDE.md):
//  - a chave fica em Secrets (OPENAI_API_KEY) — nunca no bundle;
//  - mesmo hash de entrada na mesma org = devolve a imagem já gerada, sem custo;
//  - a geração é RESERVADA no banco (reservar_geracao_croqui3d: 3/dia por
//    usuário, trial não gera) ANTES de chamar a OpenAI; sem reserva, não chama;
//  - UMA imagem por chamada, UMA tentativa, timeout fixo; erro do provedor estorna.
//
// Deploy: Edge Functions → "croqui3d_gerar", Verify JWT LIGADO (só usuário logado).
// SQL antes: supabase/croqui3d_ia.sql.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
// gpt-image-1 foi desligado pela OpenAI em 23/10/2026 (shutdown_date da API).
const MODELO = Deno.env.get('OPENAI_IMAGE_MODEL') || 'gpt-image-2';
const BUCKET = 'inspecao';
/** Teto do corpo: dois PNG/JPEG em base64 (~6 MB). */
const MAX_BYTES_IMAGEM = 4_000_000;
/** Custo estimado por imagem (tabela da OpenAI, qualidade média, 1024×1536). */
const CUSTO_USD = 0.063;

export const VERSAO_PROMPT = 'croqui3d-v1';
const PROMPT = [
  'Technical product render of an industrial pressure vessel on a pure white background.',
  'IMAGE 1 is the exact geometry: keep EXACTLY the same silhouette, proportions, orientation,',
  'camera angle, framing, number and position of nozzles, flanges, heads and supports.',
  'Do not add, remove, move or resize any part. Do not change the camera.',
  'Only replace the flat shading by realistic brushed steel / painted steel material, soft studio light, subtle shadow on the floor.',
  'If IMAGE 2 is given, use it ONLY as reference for paint color, finish and small fittings (valves, gauges) that are visible on the real equipment; never change the geometry of IMAGE 1 because of it.',
  'No text, no letters, no numbers, no dimensions, no labels, no people, no background scenery.',
].join(' ');

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const erro = (codigo: string, mensagem: string, status = 400) => json({ erro: mensagem, codigo }, status);

function dataUrlParaBlob(dataUrl: unknown): Blob | null {
  if (typeof dataUrl !== 'string') return null;
  const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(dataUrl);
  if (!m) return null;
  const bin = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
  if (bin.byteLength === 0 || bin.byteLength > MAX_BYTES_IMAGEM) return null;
  return new Blob([bin], { type: m[1] });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return erro('metodo', 'Método não permitido', 405);

  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return erro('sessao', 'Sessão expirada. Entre de novo.', 401);
  // Cliente COM o JWT do usuário: as RPCs enxergam auth.uid() e a org dele.
  const usuario = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: auth } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });

  const { data: u } = await usuario.auth.getUser();
  if (!u?.user) return erro('sessao', 'Sessão expirada. Entre de novo.', 401);

  let b: Record<string, unknown>;
  try {
    b = await req.json();
  } catch {
    return erro('dados', 'Dados inválidos.');
  }
  const tag = typeof b.tag === 'string' ? b.tag.trim().slice(0, 80) : '';
  const hash = typeof b.hashEntrada === 'string' && /^[0-9a-f]{64}$/.test(b.hashEntrada) ? b.hashEntrada : '';
  const controle = dataUrlParaBlob(b.controle);
  const foto = b.foto ? dataUrlParaBlob(b.foto) : null;
  const vertical = b.orientacao !== 'horizontal';
  if (!tag || !hash || !controle) return erro('dados', 'Faltam dados para gerar o croqui.');

  const { data: orgId } = await usuario.rpc('org_atual');
  if (!orgId) return erro('sessao', 'Organização não identificada.', 403);

  // 1. Cache: a mesma entrada (mesma geometria, mesma foto, mesmo prompt) já
  //    gerada nesta organização → devolve sem chamar a OpenAI e sem contar.
  const { data: existente } = await admin
    .from('croqui3d_geracoes')
    .select('bucket, path, bytes')
    .eq('org_id', orgId)
    .eq('hash_entrada', hash)
    .order('criado_em', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (existente) {
    const { data: uso } = await usuario.rpc('croqui3d_uso_hoje');
    return json({ ref: { bucket: existente.bucket, path: existente.path, mimeType: 'image/png', tamanho: existente.bytes ?? 0 }, cache: true, uso });
  }

  const chave = Deno.env.get('OPENAI_API_KEY');
  if (!chave) return erro('config', 'Geração por IA indisponível (configuração). Fale com o suporte.', 503);

  // 2. Reserva ANTES de gastar. -1 = limite do dia; -2 = sem permissão (trial etc.).
  const { data: restante, error: eRes } = await usuario.rpc('reservar_geracao_croqui3d');
  if (eRes) {
    console.error('reserva', eRes.message);
    return erro('reserva', 'Não foi possível reservar a geração agora.', 503);
  }
  if (restante === -2) return erro('sem_permissao', 'O croqui 3D por IA está disponível só na assinatura.', 403);
  if (restante === -1) return erro('limite', 'Limite de croquis 3D por IA de hoje atingido. Tente amanhã.', 429);

  // 3. UMA chamada ao provedor, sem retry.
  let png: Uint8Array;
  try {
    const form = new FormData();
    form.append('model', MODELO);
    form.append('prompt', PROMPT);
    form.append('n', '1');
    form.append('size', vertical ? '1024x1536' : '1536x1024');
    form.append('quality', 'medium');
    form.append('image[]', controle, 'controle.png');
    if (foto) form.append('image[]', foto, 'foto.' + (foto.type.split('/')[1] || 'jpg'));
    const res = await fetch('https://api.openai.com/v1/images/edits', {
      method: 'POST',
      headers: { Authorization: `Bearer ${chave}` },
      body: form,
      signal: AbortSignal.timeout(150_000),
    });
    const texto = await res.text();
    if (!res.ok) {
      console.error(`openai ${res.status} ${texto.slice(0, 300)}`);
      // Conta da OpenAI sem crédito: o problema é de cobrança, não de tentativa.
      if (/insufficient_quota|credit_balance_exhausted|billing/i.test(texto)) throw new Error('sem_credito');
      throw new Error('provedor');
    }
    const j = JSON.parse(texto) as { data?: { b64_json?: string }[] };
    const b64 = j.data?.[0]?.b64_json;
    if (!b64) throw new Error('vazio');
    png = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  } catch (e) {
    await usuario.rpc('estornar_geracao_croqui3d');
    console.error('geracao', (e as Error).message);
    if ((e as Error).message === 'sem_credito') {
      return erro('sem_credito', 'A conta de IA do sistema está sem crédito. Avise o administrador. Nada foi descontado do seu limite.', 503);
    }
    return erro('provedor', 'A IA não conseguiu gerar o croqui agora. Nada foi descontado do seu limite.', 502);
  }

  // 4. Arquivo novo no bucket da organização (caminho novo, sem upsert).
  const path = `${orgId}/croquis3d/${crypto.randomUUID()}.png`;
  const { error: eUp } = await admin.storage.from(BUCKET).upload(path, png, { contentType: 'image/png', upsert: false });
  if (eUp) {
    // A geração já foi paga: não estorna, mas avisa.
    console.error('upload', eUp.message);
    return erro('upload', 'O croqui foi gerado, mas não pôde ser salvo. Tente de novo.', 500);
  }
  await admin.from('croqui3d_geracoes').insert({
    org_id: orgId,
    user_id: u.user.id,
    tag,
    hash_entrada: hash,
    bucket: BUCKET,
    path,
    bytes: png.byteLength,
    modelo: MODELO,
    custo_usd: CUSTO_USD,
  });
  const { data: uso } = await usuario.rpc('croqui3d_uso_hoje');
  return json({ ref: { bucket: BUCKET, path, mimeType: 'image/png', tamanho: png.byteLength }, cache: false, restante, uso });
});
