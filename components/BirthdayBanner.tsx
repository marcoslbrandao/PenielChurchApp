import React, { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  View, Text, StyleSheet, TouchableOpacity, Linking, Animated,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BirthdayMember } from '../lib/useBirthdays';

interface BirthdayBannerProps {
  birthdays: BirthdayMember[];
  /** Mensagem da igreja (Admin › Textos › Aniversário de membro). */
  mensagem?: string | null;
}

const CHAVE_FECHADO = 'aniversario_banner_fechado_em';

export default function BirthdayBanner({ birthdays, mensagem }: BirthdayBannerProps) {
  // Fechado no X = fica fechado o resto do dia, mesmo fechando e abrindo o
  // app (antes era só estado de tela e o banner voltava a cada abertura).
  // Guarda a data de hoje no aparelho; no dia seguinte volta a aparecer.
  const hoje = new Date().toLocaleDateString('en-CA');
  const [dismissed, setDismissed] = useState(true); // escondido até ler o aparelho
  useEffect(() => {
    let vivo = true;
    AsyncStorage.getItem(CHAVE_FECHADO)
      .then(v => { if (vivo) setDismissed(v === hoje); })
      .catch(() => { if (vivo) setDismissed(false); });
    return () => { vivo = false; };
  }, [hoje]);
  const fechar = () => {
    setDismissed(true);
    AsyncStorage.setItem(CHAVE_FECHADO, hoje).catch(() => {});
  };

  if (dismissed || birthdays.length === 0) return null;

  // O código antigo prefixava 55 (Brasil) em todo telefone: um número
  // britânico como 07540880456 virava 5507540880456 e o link do WhatsApp
  // simplesmente não abria — e o .catch vazio abaixo engolia o erro, então
  // o botão "Felicitar" parecia quebrado para quase toda a congregação.
  // Agora: número já em formato internacional é respeitado; número local
  // britânico (começa com 0) recebe o 44 no lugar do 0.
  const openWhatsApp = (phone: string, name: string) => {
    const digits = phone.replace(/\D/g, '');
    const number = phone.trim().startsWith('+')
      ? digits
      : digits.startsWith('44') ? digits
      : digits.startsWith('0') ? `44${digits.slice(1)}`
      : digits;
    const msg = encodeURIComponent(
      `🎂 Feliz aniversário, ${name}! Que Deus abençoe mais um ano da sua vida! 🙏✨`
    );
    Linking.openURL(`https://wa.me/${number}?text=${msg}`).catch(() => {});
  };

  return (
    <View style={s.container}>
      {/* Header do banner */}
      <View style={s.header}>
        <View style={s.headerLeft}>
          <Text style={s.emoji}>🎂</Text>
          <View>
            <Text style={s.title}>
              {birthdays.length === 1
                ? 'Aniversário Hoje!'
                : `${birthdays.length} Aniversários Hoje!`}
            </Text>
            <Text style={s.sub}>Não esqueça de parabenizar</Text>
          </View>
        </View>
        <TouchableOpacity onPress={fechar} style={s.closeBtn}>
          <Ionicons name="close" size={16} color="rgba(255,255,255,0.6)" />
        </TouchableOpacity>
      </View>

      {!!mensagem && <Text style={s.mensagem}>{mensagem}</Text>}

      {/* Lista de aniversariantes */}
      {birthdays.map((member, idx) => (
        <View
          key={member.id}
          style={[s.memberRow, idx < birthdays.length - 1 && s.memberRowBorder]}
        >
          {/* Avatar */}
          <View style={s.avatar}>
            <Text style={s.avatarText}>
              {member.nome[0]}{member.sobrenome?.[0] ?? ''}
            </Text>
          </View>

          {/* Info */}
          <View style={{ flex: 1 }}>
            <Text style={s.memberName}>{member.nome} {member.sobrenome}</Text>
            {/* Sem a idade, a pedido do Marcos (08/10): idade não é para o mural. */}
            <Text style={s.memberAge}>🎉 Aniversário hoje!</Text>
          </View>

          {/* WhatsApp */}
          {!!member.telefone && (
            <TouchableOpacity
              style={s.waBtn}
              onPress={() => openWhatsApp(member.telefone, member.nome)}
            >
              <Ionicons name="logo-whatsapp" size={16} color="#fff" />
              <Text style={s.waBtnText}>Felicitar</Text>
            </TouchableOpacity>
          )}
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  container: {
    backgroundColor: '#1A1740',
    borderRadius: 16,
    marginBottom: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(245,200,66,0.3)',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    paddingBottom: 10,
    backgroundColor: 'rgba(245,200,66,0.12)',
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  emoji: { fontSize: 28 },
  title: { fontSize: 15, fontWeight: '800', color: '#F5C842' },
  sub: { fontSize: 11, color: 'rgba(255,255,255,0.55)', marginTop: 1 },
  closeBtn: {
    width: 28, height: 28, borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center', justifyContent: 'center',
  },
  mensagem: {
    fontSize: 13, lineHeight: 19, color: 'rgba(255,255,255,0.85)',
    paddingHorizontal: 14, paddingTop: 10, paddingBottom: 4,
  },
  memberRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingHorizontal: 14, paddingVertical: 12,
  },
  memberRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  avatar: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(245,200,66,0.2)',
    borderWidth: 1, borderColor: 'rgba(245,200,66,0.4)',
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { fontSize: 15, fontWeight: '800', color: '#F5C842' },
  memberName: { fontSize: 14, fontWeight: '700', color: '#fff' },
  memberAge: { fontSize: 12, color: 'rgba(255,255,255,0.55)', marginTop: 2 },
  waBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    backgroundColor: '#25D366',
    paddingVertical: 7, paddingHorizontal: 12, borderRadius: 20,
  },
  waBtnText: { fontSize: 12, fontWeight: '700', color: '#fff' },
});
