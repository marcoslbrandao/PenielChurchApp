// supabase/functions/transcrever-audio/index.ts
//
// Transcrição de áudio nos chats (pacote de 03/12/2026, feito em 18/12/2026),
// igual em TODOS os chats: mensagem de voz e áudio anexado.
//
//   POST { tabela, mensagem_id }   (com o token de quem pediu)
//     → { texto } | { erro }
//
// Quem pode transcrever: quem pode VER a mensagem — a consulta vai com o token
// da pessoa, então a regra do banco (RLS) de cada chat vale. A transcrição
// fica em cache (`chat_transcricoes`, por arquivo): o segundo que pedir não
// gasta de novo. Provedor: OpenAI (a mesma OPENAI_API_KEY do devocional em
// áudio), modelo gpt-4o-mini-transcribe (~US$ 0,003 por minuto).
//
// Como ligar: supabase functions deploy transcrever-audio

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const OPENAI = Deno.env.get('OPENAI_API_KEY') ?? '';
const MODELO = Deno.env.get('OPENAI_TRANSCRICAO_MODELO') ?? 'gpt-4o-mini-transcribe';
const MAX_BYTES = 25 * 1024 * 1024; // limite da OpenAI

const BUCKET_POR_TABELA: Record<string, string> = {
  chat_geral_mensagens: 'chat-geral',
  grupo_chat_mensagens: 'chat-audio',
  banda_chat_mensagens: 'chat-audio',
  conversa_mensagens: 'chat-privado',
};

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const resposta = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    if (!OPENAI) return resposta({ erro: 'sem_provedor' });
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ')) return resposta({ erro: 'sem_login' }, 401);
    const { tabela, mensagem_id } = await req.json();
    const bucket = BUCKET_POR_TABELA[String(tabela)];
    if (!bucket || !mensagem_id) return resposta({ erro: 'pedido_invalido' }, 400);

    // Com o token da pessoa: se ela não vê a mensagem, não vem nada.
    const doUsuario = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: auth } } });
    // Grupos e Banda guardam a voz em `audio_path`; os outros chats, em `midia_path`.
    const { data: linha } = await doUsuario.from(tabela).select('*').eq('id', mensagem_id).maybeSingle();
    const caminho: string | null = linha?.midia_path ?? linha?.audio_path ?? null;
    if (!caminho) return resposta({ erro: 'sem_acesso' }, 403);
    const msg = { midia_path: caminho };

    const servico = createClient(SUPABASE_URL, SERVICE_KEY);
    const { data: pronto } = await servico.from('chat_transcricoes').select('texto').eq('midia_path', msg.midia_path).maybeSingle();
    if (pronto?.texto != null) return resposta({ texto: pronto.texto });

    const { data: arquivo, error: erroArq } = await servico.storage.from(bucket).download(msg.midia_path);
    if (erroArq || !arquivo) return resposta({ erro: 'arquivo' }, 404);
    if (arquivo.size > MAX_BYTES) return resposta({ erro: 'grande' });

    const nome = msg.midia_path.split('/').pop() ?? 'audio.m4a';
    const form = new FormData();
    form.append('file', new File([arquivo], nome, { type: arquivo.type || 'audio/m4a' }));
    form.append('model', MODELO);
    const r = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST', headers: { Authorization: `Bearer ${OPENAI}` }, body: form,
    });
    if (!r.ok) return resposta({ erro: 'provedor', detalhe: (await r.text()).slice(0, 200) });
    const texto = String((await r.json()).text ?? '').trim();
    await servico.from('chat_transcricoes').upsert({ midia_path: msg.midia_path, texto });
    return resposta({ texto });
  } catch (e) {
    return resposta({ erro: String((e as Error)?.message ?? e).slice(0, 200) }, 500);
  }
});
