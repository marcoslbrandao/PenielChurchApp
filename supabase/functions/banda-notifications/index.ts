// supabase/functions/banda-notifications/index.ts
//
// Push para a EQUIPE DA BANDA — e só para ela. Três origens, uma função:
//
//   • `cultos`  — quando um culto é PUBLICADO. Não quando é criado: o culto
//     tem rascunho, e avisar a banda de uma escala em montagem faria o aviso
//     chegar duas vezes (uma errada e uma certa), que é pior que não avisar.
//   • `ensaios` — quando é PUBLICADO, igual ao culto. Ensaio também tem
//     rascunho (antes o push saía na criação, mesmo de rascunho).
//   • `banda_chat_mensagens` — agrupado por bloco de conversa. Ver abaixo.
//
// DEPLOY
//   supabase functions deploy banda-notifications
//
// E TRÊS DATABASE WEBHOOKS no painel (Database → Webhooks), todos apontando
// para esta função, com o cabeçalho `x-peniel-hook: <PUSH_HOOK_SECRET>`:
//
//   | Tabela                 | Eventos         |
//   |------------------------|-----------------|
//   | cultos                 | INSERT, UPDATE  |
//   | ensaios                | INSERT, UPDATE  |
//   | banda_chat_mensagens   | INSERT          |
//
// O UPDATE em `cultos` e em `ensaios` é o que pega o rascunho virando publicado. A função
// compara `record` com `old_record` e ignora todo o resto — um webhook de
// UPDATE dispara a cada salvamento, e sem essa comparação um ajuste de
// horário reenviaria o aviso.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { chamadaAutorizada, respostaNaoAutorizado } from '../_shared/hook-auth.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const FUSO = 'Europe/London';

/* A janela de silêncio do chat NÃO mora mais aqui. Ela é uma decisão de
 * produto que vale igual para os grupos e para a banda, e desde a migração
 * 20260919140000 vive num lugar só: `chat_janela_silencio()`, no banco.
 * Mexer nela é um UPDATE, não um deploy. */

type Corpo = {
  type?: string;
  table?: string;
  record?: Record<string, unknown>;
  old_record?: Record<string, unknown> | null;
};

function ok(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), {
    status, headers: { 'Content-Type': 'application/json' },
  });
}

/** Data de calendário em texto legível, lida da string — `new Date('2026-09-20')`
 *  é meia-noite UTC e viraria dia 19 em qualquer runtime a oeste de Londres. */
function dataBR(iso: unknown): string {
  const [a, m, d] = String(iso ?? '').split('-');
  return a && m && d ? `${d.slice(0, 2)}/${m}` : '';
}

const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

/** "Domingo, 20/09". O dia da semana sai de meio-dia UTC da data: longe da
 *  meia-noite, nenhum fuso empurra pro dia vizinho. */
function diaEData(iso: unknown): string {
  const dm = dataBR(iso);
  if (!dm) return '';
  const dt = new Date(`${String(iso).slice(0, 10)}T12:00:00Z`);
  return isNaN(dt.getTime()) ? dm : `${DIAS[dt.getUTCDay()]}, ${dm}`;
}

/** O Expo recusa mais de 100 notificações por requisição e devolve 400 para o
 *  lote inteiro — o defeito que deixou a congregação sem push de aniversário. */
async function enviarEmLotes(mensagens: unknown[]) {
  const falhas: string[] = [];
  let enviados = 0;
  for (let i = 0; i < mensagens.length; i += 100) {
    const lote = mensagens.slice(i, i + 100);
    const r = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(lote),
    });
    if (!r.ok) falhas.push(`lote ${i / 100}: ${r.status} ${(await r.text()).slice(0, 180)}`);
    else enviados += lote.length;
  }
  return { enviados, falhas };
}

Deno.serve(async (req) => {
  if (!chamadaAutorizada(req)) return respostaNaoAutorizado();

  try {
    const corpo = (await req.json().catch(() => ({}))) as Corpo;
    const tabela = corpo.table ?? '';
    const r = corpo.record ?? {};
    const anterior = corpo.old_record ?? null;

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

    let titulo = '';
    let texto = '';
    let tipo: 'culto' | 'ensaio' | 'chat';
    let referencia: string | null = null;
    let excluir: string | null = null;
    // Para onde o toque leva. `lib/destinoNotificacao.ts` traduz isto em rota.
    let dados: Record<string, unknown> = {};

    // ── CULTO ────────────────────────────────────────────────────────────
    if (tabela === 'cultos') {
      const publicadoAgora = r.publicado === true;
      const publicadoAntes = anterior ? anterior.publicado === true : false;

      // Nasce publicado, ou o rascunho foi publicado. Qualquer outro update
      // (mudou o label, mudou a data, despublicou) não avisa ninguém.
      const virouPublico = publicadoAgora && !publicadoAntes;
      if (!virouPublico) {
        return ok({ message: 'culto sem mudança de publicação — nada enviado' });
      }

      tipo = 'culto';
      referencia = String(r.id ?? '');
      // O culto nasce publicado e o push sai na criação — antes de existir
      // escala. Por isso o texto fala do setlist, que já vem junto, e não da
      // escala. Texto escolhido pelo Marcos em 21/09.
      const quando = diaEData(r.date);
      titulo = '🎶 Banda Peniel';
      texto = quando
        ? `Próximo culto — ${quando}. Veja o setlist na aba Banda.`
        : 'Próximo culto marcado. Veja o setlist na aba Banda.';
      dados = { type: 'banda', origem: 'culto', id: referencia };

    // ── ENSAIO ───────────────────────────────────────────────────────────
    } else if (tabela === 'ensaios') {
      // Mesma regra do culto: só avisa quando nasce publicado ou quando o
      // rascunho é publicado. Sem o webhook de UPDATE em `ensaios` no painel,
      // rascunho publicado depois não avisa — mas também não avisa errado.
      const publicadoAgora = r.publicado !== false;
      const publicadoAntes = anterior ? anterior.publicado !== false : false;
      if (!(publicadoAgora && !publicadoAntes)) {
        return ok({ message: 'ensaio sem mudança de publicação — nada enviado' });
      }

      tipo = 'ensaio';
      referencia = String(r.id ?? '');
      const quando = dataBR(r.date);
      const hora = String(r.time ?? '').trim();
      const local = String(r.local ?? '').trim();
      const detalhe = [quando, hora, local].filter(Boolean).join(' · ');
      titulo = '🥁 Novo ensaio marcado';
      texto = `${String(r.label ?? 'Ensaio')}${detalhe ? ` · ${detalhe}` : ''}`;
      dados = { type: 'banda', origem: 'ensaio', id: referencia };

    // ── CHAT ─────────────────────────────────────────────────────────────
    } else if (tabela === 'banda_chat_mensagens') {
      // A pergunta leva o ID DESTA mensagem, e não uma janela em minutos: a
      // função ancora a conta no `created_at` dela. Sem isso, o atraso do
      // webhook — ou duas mensagens em sequência rápida — decidiam o
      // resultado, e a mensagem que abria a conversa podia ficar muda.
      const { data: deve, error: erroJanela } = await supabase
        .rpc('banda_chat_deve_notificar', { p_mensagem_id: String(r.id ?? '') });
      if (erroJanela) throw erroJanela;

      if (deve !== true) {
        return ok({ message: 'chat: conversa já em andamento — nada enviado' });
      }

      tipo = 'chat';
      referencia = String(r.id ?? '');
      excluir = (r.autor_id as string) ?? null;
      const autor = String(r.autor_nome ?? 'Alguém').split(' ')[0];
      titulo = `💬 ${autor} no chat da Banda`;
      // Prévia da mensagem (19/10/2026, pedido do Marcos): texto cortado em
      // 100 caracteres, sem os asteriscos do negrito; anexos viram um rótulo.
      const bruto = String(r.texto ?? '').replace(/\*/g, '').trim();
      const mime = String(r.midia_mime ?? '');
      const mtipo = String(r.midia_tipo ?? '').toLowerCase();
      if (bruto) {
        texto = bruto.length > 100 ? bruto.slice(0, 100) + '…' : bruto;
      } else if (r.audio_path || mtipo.includes('audio') || mime.startsWith('audio/')) {
        texto = '🎤 Mensagem de voz';
      } else if (mtipo.includes('video') || mime.startsWith('video/')) {
        texto = '🎥 Vídeo';
      } else if (mtipo.includes('imag') || mtipo.includes('foto') || mime.startsWith('image/')) {
        texto = '📷 Foto';
      } else if (r.midia_path) {
        texto = `📄 ${String(r.midia_nome ?? 'Arquivo')}`;
      } else {
        texto = 'Nova mensagem';
      }
      dados = { type: 'banda', origem: 'chat' };

    } else {
      return ok({ message: `tabela não tratada: ${tabela}` });
    }

    // Reserva ANTES de enviar. Se o webhook disparar duas vezes — e dispara —
    // a segunda passagem do chat cai na janela e desiste. Para culto e ensaio,
    // a checagem de referência abaixo é o que impede o reenvio.
    if (tipo !== 'chat' && referencia) {
      const { data: jaFoi } = await supabase
        .from('banda_push_log')
        .select('id')
        .eq('tipo', tipo).eq('referencia', referencia)
        .maybeSingle();
      if (jaFoi) return ok({ message: `${tipo} ${referencia} já notificado` });
    }

    const { data: tokens, error: erroTokens } = await supabase
      .rpc('banda_tokens_para_push', { p_excluir: excluir });
    if (erroTokens) throw erroTokens;

    let lista = ((tokens ?? []) as { token: string }[]).map(t => t.token);
    // Chat da Banda silenciado por alguém (01/12/2026): os aparelhos dessa
    // pessoa ficam de fora. Culto e ensaio continuam chegando para todos.
    if (tipo === 'chat') {
      const { data: mudos } = await supabase.rpc('usuarios_mudos', { p_chave: 'banda' });
      const ids = ((mudos ?? []) as string[]).map(String);
      if (ids.length > 0) {
        const { data: tks } = await supabase.from('push_tokens').select('token').in('user_id', ids);
        const fora = new Set(((tks ?? []) as { token: string }[]).map(t => t.token));
        lista = lista.filter(tk => !fora.has(tk));
      }
    }
    if (lista.length === 0) {
      return ok({ message: 'nenhum token da banda' });
    }

    await supabase.from('banda_push_log').insert({ tipo, referencia });

    const mensagens = lista.map(token => ({
      to: token,
      title: titulo,
      body: texto,
      sound: 'default',
      data: dados,
    }));

    const { enviados, falhas } = await enviarEmLotes(mensagens);

    return ok({ success: true, tipo, tokens: lista.length, enviados, falhas });

  } catch (err: any) {
    console.error('banda-notifications:', err?.message);
    return ok({ error: err?.message ?? 'falhou' }, 500);
  }
});