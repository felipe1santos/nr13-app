// Leitura da API do Asaas (só GET) para asaas_webhook e asaas_sync.
const ASAAS_URL = (Deno.env.get('ASAAS_API_URL') || 'https://api.asaas.com/v3').replace(/\/$/, '');

export class AsaasHttp extends Error {
  status: number;
  constructor(caminho: string, status: number) {
    super(`Asaas ${caminho.split('?')[0]} → ${status}`);
    this.status = status;
  }
}

export async function lerAsaas<T>(caminho: string): Promise<T> {
  const res = await fetch(`${ASAAS_URL}${caminho}`, {
    headers: { access_token: Deno.env.get('ASAAS_API_KEY') ?? '', Accept: 'application/json', 'User-Agent': 'SistemaNR13' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new AsaasHttp(caminho, res.status);
  return (await res.json()) as T;
}
