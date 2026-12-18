import React, { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  View, Text, StyleSheet, TouchableOpacity, Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BirthdayMember } from '../lib/useBirthdays';

interface BirthdayBannerProps {
  birthdays: BirthdayMember[];
  /** Mensagem da igreja (Admin › Textos › Aniversário de membro). */
  mensagem?: string | null;
  /** Felicitar no Chat da Igreja (18/12/2026: saiu o WhatsApp — a igreja
   *  toda está no chat do app). Sem esta função (ex.: visitante, que não
   *  entra no Chat da Igreja), o botão não aparece. */
  onFelicitar?: (member: BirthdayMember) => void;
}

const CHAVE_FECHADO = 'aniversario_banner_fechado_em';

export default function BirthdayBanner({ birthdays, mensagem, onFelicitar }: BirthdayBannerProps) {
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
            {member.avatar_url ? (
              <Image source={{ uri: member.avatar_url }} style={s.avatarFoto} />
            ) : (
              <Text style={s.avatarText}>
                {member.nome[0]}{member.sobrenome?.[0] ?? ''}
              </Text>
            )}
          </View>

          {/* Info */}
          <View style={{ flex: 1 }}>
            <Text style={s.memberName}>{member.nome} {member.sobrenome}</Text>
            {/* Sem a idade, a pedido do Marcos (08/10): idade não é para o mural. */}
            <Text style={s.memberAge}>🎉 Aniversário hoje!</Text>
          </View>

          {/* Felicitar → Chat da Igreja, com a mensagem já escrita */}
          {!!onFelicitar && (
            <TouchableOpacity
              style={s.waBtn}
              onPress={() => onFelicitar(member)}
            >
              <Ionicons name="chatbubbles" size={16} color="#fff" />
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
    overflow: 'hidden',
  },
  avatarFoto: { width: 40, height: 40, borderRadius: 20 },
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
