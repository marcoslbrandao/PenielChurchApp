// supabase/functions/shorts-sincronizar/index.ts
//
// Shorts do canal na aba Midia > Shorts (04/12/2026, pedido do Marcos).
//
// Antes, a secao Shorts geral so mostrava o que era gravado pelo app. Os
// cortes do culto, subidos pelo YouTube Studio na playlist "Shorts do Culto",
// ficavam de fora (apareciam so misturados em Videos).
//
// Agora um cron chama esta funcao a cada 30 min. Ela:
// 1. acha as playlists do canal cujo titulo comeca com "Shorts" (hoje:
//    "Shorts · Peniel Church" e "Shorts do Culto · Peniel Church"). As
//    playlists dos grupos ("Homens · Peniel Church" etc.) nao entram;
// 2. pega os videos PUBLICOS dessas playlists (agendado/privado so entra
//    quando ficar publico);
// 3. insere em shorts_videos (grupo null, origem 'playlist') o que ainda nao
//    esta la. O que foi gravado pelo app ja esta (origem 'app') e nao duplica;
// 4. tira do app o que saiu das playlists ou deixou de ser publico (so as
//    linhas origem 'playlist').
// Sem push: o content-notifications ignora origem 'playlist' (senao seriam
// 2 pushes por dia com os cortes, e uma enxurrada na primeira rodada).
//
// Cota do YouTube: ~4 unidades por rodada (playlists + itens + status), ~200/dia.
// Usa os mesmos YOUTUBE_CLIENT_ID / _SECRET / _REFRESH_TOKEN dos Shorts.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { chamadaAutorizada, respostaNaoAutorizado } from '../_shared/hook-auth.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const YT_ID = Deno.env.get('YOUTUBE_CLIENT_ID') ?? '';
const YT_SECRET = Deno.env.get('YOUTUBE_CLIENT_SECRET') ?? '';
const YT_REFRESH = Deno.env.get('YOUTUBE_REFRESH_TOKEN') ?? '';
const API = 'https://www.googleapis.com/youtube/v3';
const MAX_POR_PLAYLIST = 100;

const json = (c: unknown, status = 200) => new Response(JSON.stringify(c), { status, headers: { 'Content-Type': 'application/json' } });

// Mesmo jeito de achar o id que o app usa (lib/youtube.ts).
function idDoYoutube(url: string): string | null {
  const m = String(url ?? '').match(/(?:youtu\.be\/|v=|\/shorts\/|\/embed\/|\/live\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

async function yt(caminho: string, token: string) {
  const r = await fetch(`${API}/${caminho}`, { headers: { Authorization: `Bearer ${token}` } });
  const j = await r.json();
  if (!r.ok) throw new Error(`youtube ${r.status}: ${JSON.stringify(j).slice(0, 200)}`);
  return j;
}

Deno.serve(async (req) => {
  if (!chamadaAutorizada(req)) return respostaNaoAutorizado();
  const admin = createClient(SUPABASE_URL, SERVICE_KEY);
  try {
    const t = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: YT_ID, client_secret: YT_SECRET, refresh_token: YT_REFRESH, grant_type: 'refresh_token' }),
    }).then(r => r.json());
    if (!t.access_token) throw new Error('youtube_token');
    const token = t.access_token as string;

    // 1. Playlists "Shorts..." do canal.
    const pls: { id: string; titulo: string }[] = [];
    let pag = '';
    do {
      const j = await yt(`playlists?part=snippet&mine=true&maxResults=50${pag ? `&pageToken=${pag}` : ''}`, token);
      for (const p of j.items ?? []) {
        const titulo = String(p.snippet?.title ?? '');
        if (/^shorts\b/i.test(titulo.trim())) pls.push({ id: p.id, titulo });
      }
      pag = j.nextPageToken ?? '';
    } while (pag);

    // 2. Itens das playlists.
    const itens = new Map<string, { titulo: string; publicado: string }>();
    for (const pl of pls) {
      let pg = '';
      let n = 0;
      do {
        const j = await yt(`playlistItems?part=snippet,contentDetails&maxResults=50&playlistId=${pl.id}${pg ? `&pageToken=${pg}` : ''}`, token);
        for (const it of j.items ?? []) {
          const vid = it.contentDetails?.videoId;
          if (!vid || itens.has(vid)) continue;
          itens.set(vid, {
            titulo: String(it.snippet?.title ?? ''),
            publicado: it.contentDetails?.videoPublishedAt ?? it.snippet?.publishedAt ?? new Date().toISOString(),
          });
          n++;
        }
        pg = n < MAX_POR_PLAYLIST ? (j.nextPageToken ?? '') : '';
      } while (pg);
    }

    // Status real de cada video (publico de verdade, titulo atual).
    const publicos = new Map<string, { titulo: string; publicado: string }>();
    const ids = [...itens.keys()];
    for (let i = 0; i < ids.length; i += 50) {
      const j = await yt(`videos?part=status,snippet&id=${ids.slice(i, i + 50).join(',')}`, token);
      for (const v of j.items ?? []) {
        if (v.status?.privacyStatus !== 'public' || v.status?.uploadStatus === 'rejected') continue;
        publicos.set(v.id, {
          titulo: String(v.snippet?.title ?? itens.get(v.id)?.titulo ?? '').replace(/\s*#shorts\b/gi, '').trim() || 'Peniel Church',
          publicado: v.snippet?.publishedAt ?? itens.get(v.id)!.publicado,
        });
      }
    }

    // 3. O que ja esta no app (Shorts gerais).
    const { data: atuais, error: e0 } = await admin.from('shorts_videos').select('id, url, origem').is('grupo', null).eq('plataforma', 'youtube');
    if (e0) throw e0;
    const noApp = new Map<string, { id: string; origem: string | null }>();
    for (const r of atuais ?? []) {
      const vid = idDoYoutube(r.url);
      if (vid) noApp.set(vid, { id: r.id, origem: r.origem });
    }

    const novos = [...publicos.entries()]
      .filter(([vid]) => !noApp.has(vid))
      .map(([vid, v]) => ({
        titulo: v.titulo.slice(0, 200),
        url: `https://www.youtube.com/shorts/${vid}`,
        plataforma: 'youtube',
        grupo: null,
        origem: 'playlist',
        created_at: v.publicado,
      }));
    if (novos.length) {
      const { error } = await admin.from('shorts_videos').insert(novos);
      if (error) throw error;
    }

    // 4. Saiu da playlist ou deixou de ser publico: sai do app (so os sincronizados).
    // Se a busca no YouTube nao trouxe nenhuma playlist, nao apaga nada.
    const sair = pls.length
      ? [...noApp.entries()].filter(([vid, r]) => r.origem === 'playlist' && !publicos.has(vid)).map(([, r]) => r.id)
      : [];
    if (sair.length) {
      const { error } = await admin.from('shorts_videos').delete().in('id', sair);
      if (error) throw error;
    }

    const res = { playlists: pls.map(p => p.titulo), publicos: publicos.size, inseridos: novos.length, removidos: sair.length };
    console.log('shorts-sincronizar', JSON.stringify(res));
    return json(res);
  } catch (e) {
    console.error('shorts-sincronizar: erro', String((e as Error)?.message ?? e));
    return json({ error: String((e as Error)?.message ?? e).slice(0, 300) }, 500);
  }
});
