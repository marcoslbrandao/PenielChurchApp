// supabase/functions/versao-play/index.ts
//
// Versão do Android publicada no Google Play → app_versao.versao_recomendada
// (05/12/2026).
//
// POR QUE
// No iPhone o app descobre sozinho a versão da App Store (itunes lookup). O
// Google não tem consulta pública: o aviso do Android dependia de alguém
// atualizar a "versão recomendada" no painel Admin (ficou parada em 1.6.0).
// Esta função pergunta ao Google Play, pela API oficial (Android Publisher),
// qual versão está na faixa de produção e grava esse número. O app (lib/
// versaoDoApp.ts) já mostra o aviso para quem estiver abaixo dele.
//
// CREDENCIAL
// A mesma conta de serviço que o `eas submit` usa (google-play-service-account
// .json, fora do git). Gravar como segredo, uma vez:
//   npx supabase@2 secrets set GOOGLE_PLAY_SA="$(cat google-play-service-account.json)"
//
// SÓ SOBE, NUNCA DESCE: se o número do Play for menor ou igual ao do banco
// (ex.: o admin pôs um número à mão), nada muda.
//
// CRON: de hora em hora (migração 20261205210000_versao_play.sql). Não recebe
// nenhum dado de quem chama: só lê o Play e grava o número de lá. Por isso
// pode ser chamada com a chave anônima, como os outros crons.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const PACOTE = 'org.uk.penielchurch.app';
const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACOTE}`;

const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json' } });

function b64url(dados: ArrayBuffer | Uint8Array | string): string {
  const bytes = typeof dados === 'string' ? new TextEncoder().encode(dados) : new Uint8Array(dados);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function tokenDoPlay(): Promise<string> {
  const sa = JSON.parse(Deno.env.get('GOOGLE_PLAY_SA') ?? '{}');
  if (!sa.client_email || !sa.private_key) throw new Error('segredo GOOGLE_PLAY_SA ausente');
  const agora = Math.floor(Date.now() / 1000);
  const cab = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const corpo = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: 'https://oauth2.googleapis.com/token',
    iat: agora,
    exp: agora + 3600,
  }));
  const pem = String(sa.private_key).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const chave = await crypto.subtle.importKey(
    'pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'],
  );
  const assinatura = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', chave, new TextEncoder().encode(`${cab}.${corpo}`));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${cab}.${corpo}.${b64url(assinatura)}`,
    }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error(`token do Play recusado: ${d.error ?? r.status}`);
  return d.access_token;
}

/** -1 se a < b, 0 se iguais, 1 se a > b. */
function comparar(a: string, b: string): number {
  const pa = a.split('.').map(n => parseInt(n, 10) || 0);
  const pb = b.split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

/** Maior versão (x.y.z) liberada na produção do Play, ou null. */
async function versaoNaProducao(): Promise<string | null> {
  const token = await tokenDoPlay();
  const h = { Authorization: `Bearer ${token}` };
  // Ler as faixas exige abrir uma "edição"; ela é apagada no fim, sem publicar nada.
  const e = await fetch(`${API}/edits`, { method: 'POST', headers: h });
  const edicao = await e.json().catch(() => ({}));
  if (!e.ok || !edicao.id) throw new Error(`Play não abriu a edição: ${e.status} ${JSON.stringify(edicao).slice(0, 200)}`);
  try {
    const t = await fetch(`${API}/edits/${edicao.id}/tracks/production`, { headers: h });
    const faixa = await t.json().catch(() => ({}));
    if (!t.ok) throw new Error(`Play não leu a produção: ${t.status} ${JSON.stringify(faixa).slice(0, 200)}`);
    // `completed` = 100%; `inProgress` = liberação gradual (já chega a parte
    // das pessoas). Rascunho e pausada não contam.
    const versoes = (faixa.releases ?? [])
      .filter((r: any) => r.status === 'completed' || r.status === 'inProgress')
      .map((r: any) => String(r.name ?? '').match(/\d+\.\d+\.\d+/)?.[0])
      .filter((v: unknown): v is string => !!v)
      .sort((a: string, b: string) => comparar(b, a));
    return versoes[0] ?? null;
  } finally {
    await fetch(`${API}/edits/${edicao.id}`, { method: 'DELETE', headers: h }).catch(() => {});
  }
}

Deno.serve(async () => {
  try {
    const noPlay = await versaoNaProducao();
    if (!noPlay) return json({ ok: true, noPlay: null, mudou: false });

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data } = await admin.from('app_versao').select('versao_recomendada').eq('plataforma', 'android').maybeSingle();
    const antes = (data?.versao_recomendada as string | undefined) ?? '0.0.0';
    if (comparar(noPlay, antes) <= 0) return json({ ok: true, noPlay, antes, mudou: false });

    const { error } = await admin.from('app_versao')
      .update({ versao_recomendada: noPlay, atualizado_em: new Date().toISOString() })
      .eq('plataforma', 'android');
    if (error) throw new Error(error.message);
    console.log(`versao-play: Android ${antes} -> ${noPlay}`);
    return json({ ok: true, noPlay, antes, mudou: true });
  } catch (e) {
    console.error('versao-play:', e);
    return json({ ok: false, error: String((e as Error)?.message ?? e) }, 502);
  }
});
