// supabase/functions/gifs/index.ts
//
// Busca de GIFs no chat (pedido do Marcos, 01/12/2026: "o pessoal quer os
// GIFs, como no WhatsApp"). O Tenor (Google) fechou a API em 30/06/2026; o
// WhatsApp passou para o GIPHY, e aqui também.
//
//   POST { q?: string, offset?: number, lang?: 'pt'|'en'|'es'|'fr' }
//     → { disponivel: boolean, itens: [{ id, previa, gif, largura, altura }], proximo }
//   Sem `q` (ou vazio): os GIFs em alta.
//
// A chave fica só aqui (secret GIPHY_API_KEY), nunca no app. Sem a chave:
// { disponivel: false } e o app mostra o aviso na aba GIFs.
// Classificação "g": só conteúdo para todas as idades (é o chat da igreja).
// Só quem está logado usa (o JWT é conferido pelo Supabase e aqui).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const GIPHY = Deno.env.get('GIPHY_API_KEY') ?? '';
const POR_PAGINA = 24;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (c: unknown, status = 200) =>
  new Response(JSON.stringify(c), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const auth = req.headers.get('Authorization') ?? '';
    const sb = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: auth } } });
    const { data: u } = await sb.auth.getUser();
    if (!u?.user) return json({ erro: 'sem_acesso' }, 401);

    if (!GIPHY) return json({ disponivel: false, itens: [], proximo: null });

    const corpo = await req.json().catch(() => ({}));
    const q = String(corpo.q ?? '').trim().slice(0, 50);
    const offset = Math.max(0, Math.min(4900, Number(corpo.offset ?? 0) || 0));
    const lang = ['pt', 'en', 'es', 'fr'].includes(corpo.lang) ? corpo.lang : 'pt';

    const url = new URL(q ? 'https://api.giphy.com/v1/gifs/search' : 'https://api.giphy.com/v1/gifs/trending');
    url.searchParams.set('api_key', GIPHY);
    url.searchParams.set('limit', String(POR_PAGINA));
    url.searchParams.set('offset', String(offset));
    url.searchParams.set('rating', 'g');
    url.searchParams.set('bundle', 'messaging_non_clips');
    if (q) { url.searchParams.set('q', q); url.searchParams.set('lang', lang); }

    const r = await fetch(url);
    if (!r.ok) return json({ disponivel: true, itens: [], proximo: null, erro: `giphy ${r.status}` });
    const g = await r.json();

    const itens = (g.data ?? []).map((x: any) => {
      const im = x.images ?? {};
      // Prévia leve para a grade; para enviar, a versão "downsized" (até ~2 MB).
      const previa = im.fixed_width_downsampled?.url ?? im.fixed_width?.url ?? im.preview_gif?.url;
      const envio = im.downsized ?? im.fixed_height ?? im.original;
      return {
        id: x.id,
        previa,
        gif: envio?.url,
        largura: Number(envio?.width) || null,
        altura: Number(envio?.height) || null,
      };
    }).filter((i: any) => i.previa && i.gif);

    const total = Number(g.pagination?.total_count ?? 0);
    const proximo = offset + POR_PAGINA < Math.min(total, 4999) ? offset + POR_PAGINA : null;
    return json({ disponivel: true, itens, proximo });
  } catch (e) {
    return json({ disponivel: true, itens: [], proximo: null, erro: String(e) }, 200);
  }
});
