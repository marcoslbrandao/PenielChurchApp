// lib/presenca.ts
//
// "online" e "digitando…" (pedido do Marcos, 01/12/2026, como no WhatsApp).
// Nada disso passa pelo banco: é o Realtime do Supabase.
//
// • Online: um canal de presença só, `peniel-online`. Quem está com o app
//   aberto (em primeiro plano, logado e membro) aparece ali pelo id da conta.
//   O <PresencaOnline/> do App.tsx mantém isso; as telas só leem.
// • Digitando: um canal de broadcast por chat (`digitando:<chave>`). Quem
//   digita manda um sinal a cada ~2,5 s; quem recebe mostra "digitando…" por
//   até 4 s depois do último sinal.
//
// Só o id da conta (e o primeiro nome no "digitando") viajam — nada do texto.

import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabase';

// ── Online ──────────────────────────────────────────────────────────────────
let onlineAgora = new Set<string>();
const ouvintes = new Set<(s: Set<string>) => void>();
const avisar = () => ouvintes.forEach(f => f(onlineAgora));

/** Liga a presença global enquanto o app está aberto. Usado uma vez, no App. */
export function usePresencaGlobal(userId: string | null | undefined, ativo: boolean) {
  useEffect(() => {
    if (!userId || !ativo) return;
    let canal: RealtimeChannel | null = null;
    let emPrimeiroPlano = AppState.currentState === 'active';

    const entrar = () => {
      if (canal) return;
      canal = supabase.channel('peniel-online', { config: { presence: { key: userId } } });
      canal
        .on('presence', { event: 'sync' }, () => {
          const estado = canal?.presenceState() ?? {};
          onlineAgora = new Set(Object.keys(estado));
          avisar();
        })
        .subscribe(st => {
          if (st === 'SUBSCRIBED') canal?.track({ em: Date.now() }).catch(() => {});
        });
    };
    const sair = () => {
      const c = canal;
      canal = null;
      if (c) { c.untrack().catch(() => {}); supabase.removeChannel(c); }
      onlineAgora = new Set();
      avisar();
    };

    if (emPrimeiroPlano) entrar();
    const sub = AppState.addEventListener('change', e => {
      const agora = e === 'active';
      if (agora === emPrimeiroPlano) return;
      emPrimeiroPlano = agora;
      if (agora) entrar(); else sair();
    });
    return () => { sub.remove(); sair(); };
  }, [userId, ativo]);
}

/** Esta pessoa está com o app aberto agora? */
export function useEstaOnline(outroId: string | null | undefined): boolean {
  const [on, setOn] = useState(() => !!outroId && onlineAgora.has(outroId));
  useEffect(() => {
    if (!outroId) { setOn(false); return; }
    const f = (s: Set<string>) => setOn(s.has(outroId));
    ouvintes.add(f);
    f(onlineAgora);
    return () => { ouvintes.delete(f); };
  }, [outroId]);
  return on;
}

// ── Digitando ───────────────────────────────────────────────────────────────
const MOSTRAR_MS = 4000;
const ENVIAR_A_CADA_MS = 2500;

export function useDigitando(chave: string, userId: string, nome: string, ativo: boolean) {
  const canalRef = useRef<RealtimeChannel | null>(null);
  const ultimoEnvio = useRef(0);
  const [quem, setQuem] = useState<Record<string, { nome: string; ate: number }>>({});

  useEffect(() => {
    if (!ativo || !chave) return;
    const canal = supabase.channel(`digitando:${chave}`, { config: { broadcast: { self: false } } });
    canal.on('broadcast', { event: 'digitando' }, ({ payload }) => {
      const p = payload as { uid?: string; nome?: string; parou?: boolean };
      if (!p?.uid || p.uid === userId) return;
      setQuem(prev => {
        const n = { ...prev };
        if (p.parou) delete n[p.uid!];
        else n[p.uid!] = { nome: (p.nome ?? '').split(' ')[0] || '…', ate: Date.now() + MOSTRAR_MS };
        return n;
      });
    }).subscribe();
    canalRef.current = canal;
    const limpeza = setInterval(() => {
      setQuem(prev => {
        const agora = Date.now();
        const vivos = Object.entries(prev).filter(([, v]) => v.ate > agora);
        return vivos.length === Object.keys(prev).length ? prev : Object.fromEntries(vivos);
      });
    }, 1000);
    return () => {
      clearInterval(limpeza);
      canalRef.current = null;
      supabase.removeChannel(canal);
      setQuem({});
    };
  }, [chave, userId, ativo]);

  /** Chame a cada letra; manda no máximo um sinal a cada 2,5 s. */
  const avisarDigitando = () => {
    const agora = Date.now();
    if (agora - ultimoEnvio.current < ENVIAR_A_CADA_MS) return;
    ultimoEnvio.current = agora;
    canalRef.current?.send({ type: 'broadcast', event: 'digitando', payload: { uid: userId, nome } }).catch(() => {});
  };
  /** Ao enviar a mensagem: some o "digitando…" na hora. */
  const pararDeDigitar = () => {
    ultimoEnvio.current = 0;
    canalRef.current?.send({ type: 'broadcast', event: 'digitando', payload: { uid: userId, parou: true } }).catch(() => {});
  };

  const nomes = Object.values(quem).map(v => v.nome);
  return { digitando: nomes, avisarDigitando, pararDeDigitar };
}
