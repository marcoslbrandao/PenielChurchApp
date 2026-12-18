import { useState, useEffect, useCallback } from 'react';
import { supabase } from './supabase';

export type BirthdayMember = {
  id: string;
  nome: string;
  sobrenome: string;
  data_nascimento: string;
  telefone: string;
  idade: number;
  /** Foto do perfil do app (profiles.avatar_url), se a ficha tiver conta. */
  avatar_url?: string | null;
};

export function useBirthdays() {
  const [todayBirthdays, setTodayBirthdays] = useState<BirthdayMember[]>([]);
  const [monthBirthdays, setMonthBirthdays] = useState<BirthdayMember[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchBirthdays = useCallback(async () => {
    const today = new Date();
    const todayMonth = String(today.getMonth() + 1).padStart(2, '0');
    const todayDay = String(today.getDate()).padStart(2, '0');

    const { data, error } = await supabase
      .from('members')
      .select('id, nome, sobrenome, data_nascimento, telefone, profile_id')
      .not('data_nascimento', 'is', null);

    if (error || !data) { setLoading(false); return; }

    const withAge = data
      .filter((m: any) => m.data_nascimento)
      .map((m: any) => {
        const dob = new Date(m.data_nascimento);
        const month = String(dob.getMonth() + 1).padStart(2, '0');
        const day = String(dob.getDate()).padStart(2, '0');
        const age = today.getFullYear() - dob.getFullYear();
        return { ...m, _month: month, _day: day, idade: age };
      });

    // Aniversários de hoje
    const todays = withAge.filter(m => m._month === todayMonth && m._day === todayDay);
    // Aniversários do mês
    const months = withAge.filter(m => m._month === todayMonth).sort((a, b) => Number(a._day) - Number(b._day));

    // Foto do perfil (18/12/2026): o banner mostrava só as iniciais.
    // Busca só a dos aniversariantes de hoje; sem foto, ficam as iniciais.
    const idsPerfil = todays.map((m: any) => m.profile_id).filter(Boolean);
    if (idsPerfil.length) {
      const { data: perfis } = await supabase.from('profiles').select('id, avatar_url').in('id', idsPerfil);
      const fotos: Record<string, string> = {};
      (perfis ?? []).forEach((p: any) => { if (p.avatar_url) fotos[p.id] = p.avatar_url; });
      todays.forEach((m: any) => { m.avatar_url = m.profile_id ? fotos[m.profile_id] ?? null : null; });
    }

    setTodayBirthdays(todays as BirthdayMember[]);
    setMonthBirthdays(months as BirthdayMember[]);
    setLoading(false);
  }, []);

  useEffect(() => { fetchBirthdays(); }, [fetchBirthdays]);

  return { todayBirthdays, monthBirthdays, loading, refetch: fetchBirthdays };
}
