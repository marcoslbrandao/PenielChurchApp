// components/CameraDoChat.tsx
//
// Câmera do chat no estilo WhatsApp (18/12/2026), igual em TODOS os chats:
//   • toque no botão = foto; segure = grava vídeo (solte para parar);
//   • virar câmera, flash, tempo da gravação;
//   • depois de tirar/gravar: prévia com "Enviar" e "Refazer".
// expo-camera está no app desde a 1.5.3. Só é montado quando o módulo
// nativo ExpoCamera existe (o ChatGeralModal confere antes de carregar).
import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, Modal, Platform, Alert, ActivityIndicator, Image, Pressable,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { useGravacaoComLigacao } from '../lib/gravacaoVideo';

const KeepAwake = requireOptionalNativeModule<{ activate(tag: string): Promise<void>; deactivate(tag: string): Promise<void> }>('ExpoKeepAwake');
const TAG_TELA = 'peniel-camera-chat';
const SEGURAR_MS = 280;
const p2 = (n: number) => String(n).padStart(2, '0');

export type Capturado =
  | { tipo: 'foto'; uri: string; width: number; height: number }
  | { tipo: 'video'; uri: string; duracaoMs: number };

export default function CameraDoChat({ visivel, maxSegundos, onFechar, onEnviar }: {
  visivel: boolean;
  maxSegundos: number;
  onFechar: () => void;
  onEnviar: (c: Capturado) => void;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const camera = useRef<CameraView | null>(null);
  const [permCam, pedirCam] = useCameraPermissions();
  const [permMic, pedirMic] = useMicrophonePermissions();
  const [frente, setFrente] = useState(false);
  const [flash, setFlash] = useState(false);
  const [modo, setModo] = useState<'picture' | 'video'>('picture');
  const [pronta, setPronta] = useState(false);
  const [gravando, setGravando] = useState(false);
  const [seg, setSeg] = useState(0);
  const [previa, setPrevia] = useState<Capturado | null>(null);
  const inicio = useRef(0);
  const timerSegurar = useRef<ReturnType<typeof setTimeout> | null>(null);
  const segurando = useRef(false);
  const esperandoPronta = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!visivel) {
      setGravando(false); setSeg(0); setPronta(false); setPrevia(null); setModo('picture'); setFlash(false);
      return;
    }
    (async () => {
      const c = permCam?.granted ? permCam : await pedirCam();
      if (!c?.granted) { Alert.alert(t('chatGeral.permissaoCamera')); onFechar(); return; }
      // Microfone só é pedido para vídeo, mas pede já para não travar no meio.
      if (!permMic?.granted) await pedirMic();
    })();
  }, [visivel]);

  useEffect(() => {
    if (!visivel || !KeepAwake) return;
    KeepAwake.activate(TAG_TELA).catch(() => {});
    return () => { KeepAwake.deactivate(TAG_TELA).catch(() => {}); };
  }, [visivel]);

  useEffect(() => {
    if (!gravando) return;
    const id = setInterval(() => setSeg(Math.floor((Date.now() - inicio.current) / 1000)), 250);
    return () => clearInterval(id);
  }, [gravando]);

  // Ligação tocando não para; atendida, para e a parte gravada vai para a prévia.
  const fim = useGravacaoComLigacao(visivel, gravando, () => { segurando.current = false; camera.current?.stopRecording(); });

  const aoFicarPronta = () => {
    setPronta(true);
    const f = esperandoPronta.current;
    esperandoPronta.current = null;
    f?.();
  };

  const tirarFoto = async () => {
    if (!camera.current || !pronta) return;
    try {
      const f = await camera.current.takePictureAsync({ quality: 0.7, skipProcessing: Platform.OS === 'android' });
      if (f?.uri) setPrevia({ tipo: 'foto', uri: f.uri, width: f.width, height: f.height });
    } catch (e: any) {
      Alert.alert(t('chatGeral.erroEnviar'), String(e?.message ?? ''));
    }
  };

  const comecarVideo = async () => {
    if (!permMic?.granted) {
      const m = await pedirMic();
      if (!m?.granted) { Alert.alert(t('chatGeral.permissaoMicrofone')); return; }
    }
    const gravarAgora = async () => {
      if (!camera.current || !segurando.current) { setModo('picture'); return; }
      inicio.current = Date.now();
      setSeg(0);
      setGravando(true);
      try {
        const r = await camera.current.recordAsync({
          maxDuration: maxSegundos,
          ...(Platform.OS === 'ios' ? { codec: 'avc1' as const } : {}),
        });
        const duracaoMs = fim() - inicio.current;
        setGravando(false);
        setModo('picture');
        if (r?.uri && duracaoMs > 600) setPrevia({ tipo: 'video', uri: r.uri, duracaoMs });
      } catch (e: any) {
        setGravando(false);
        setModo('picture');
        Alert.alert(t('chatGeral.erroEnviar'), String(e?.message ?? ''));
      }
    };
    if (modo === 'video' && pronta) { gravarAgora(); return; }
    // Troca a câmera para vídeo e grava assim que ela avisar que está pronta.
    esperandoPronta.current = gravarAgora;
    setPronta(false);
    setModo('video');
  };

  const pressionar = () => {
    if (!pronta || previa) return;
    segurando.current = true;
    timerSegurar.current = setTimeout(() => { timerSegurar.current = null; comecarVideo(); }, SEGURAR_MS);
  };
  const soltar = () => {
    segurando.current = false;
    if (timerSegurar.current) {
      // Soltou antes do tempo: foi um toque — foto.
      clearTimeout(timerSegurar.current);
      timerSegurar.current = null;
      tirarFoto();
      return;
    }
    esperandoPronta.current = null;
    if (gravando) camera.current?.stopRecording();
  };

  const liberado = !!permCam?.granted;
  const max = `${Math.floor(maxSegundos / 60)}:${p2(maxSegundos % 60)}`;

  return (
    <Modal visible={visivel} animationType="slide" onRequestClose={() => { if (!gravando) onFechar(); }}>
      <View style={s.tela}>
        {previa ? (
          <>
            {previa.tipo === 'foto'
              ? <Image source={{ uri: previa.uri }} style={StyleSheet.absoluteFill} resizeMode="contain" />
              : (
                <View style={[StyleSheet.absoluteFill, s.centro]}>
                  <Ionicons name="videocam" size={64} color="rgba(255,255,255,0.8)" />
                  <Text style={{ color: '#fff', marginTop: 10, fontSize: 16, fontWeight: '700' }}>
                    {t('cameraChat.videoGravado', { t: `${Math.floor(previa.duracaoMs / 60000)}:${p2(Math.round(previa.duracaoMs / 1000) % 60)}` })}
                  </Text>
                </View>
              )}
            <View style={[s.base, { paddingBottom: insets.bottom + 24 }]}>
              <TouchableOpacity style={s.botaoTexto} onPress={() => setPrevia(null)}>
                <Ionicons name="refresh" size={20} color="#fff" />
                <Text style={s.botaoTextoTxt}>{t('cameraChat.refazer')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.enviar} onPress={() => { const c = previa; setPrevia(null); onEnviar(c); }}
                accessibilityLabel={t('cameraChat.enviar')}>
                <Ionicons name="send" size={26} color="#fff" style={{ marginLeft: 3 }} />
              </TouchableOpacity>
            </View>
          </>
        ) : (
          <>
            {liberado ? (
              <CameraView
                ref={camera}
                style={StyleSheet.absoluteFill}
                mode={modo}
                facing={frente ? 'front' : 'back'}
                enableTorch={flash && modo === 'video'}
                flash={flash ? 'on' : 'off'}
                videoQuality="720p"
                videoBitrate={2_500_000}
                onCameraReady={aoFicarPronta}
              />
            ) : (
              <ActivityIndicator color="#fff" style={{ marginTop: 120 }} />
            )}
            <View style={[s.topo, { paddingTop: insets.top + 10 }]}>
              <TouchableOpacity style={s.btnRedondo} onPress={onFechar} disabled={gravando}>
                <Ionicons name="close" size={24} color={gravando ? 'rgba(255,255,255,0.3)' : '#fff'} />
              </TouchableOpacity>
              {gravando ? (
                <View style={[s.tempo, { backgroundColor: '#E53935' }]}>
                  <Text style={s.tempoTexto}>{Math.floor(seg / 60)}:{p2(seg % 60)} / {max}</Text>
                </View>
              ) : <View />}
              <TouchableOpacity style={s.btnRedondo} onPress={() => setFlash(f => !f)} disabled={gravando}>
                <Ionicons name={flash ? 'flash' : 'flash-off'} size={22} color="#fff" />
              </TouchableOpacity>
            </View>
            <View style={[s.baseCamera, { paddingBottom: insets.bottom + 18 }]}>
              {!gravando && <Text style={s.dica}>{t('cameraChat.dica')}</Text>}
              <View style={s.linha}>
                <View style={{ width: 52 }} />
                <Pressable onPressIn={pressionar} onPressOut={soltar} disabled={!pronta && !gravando}
                  style={[s.gatilhoFora, gravando && { borderColor: '#E53935', transform: [{ scale: 1.18 }] }]}
                  accessibilityLabel={t('cameraChat.dica')}>
                  <View style={gravando ? s.gatilhoGravando : s.gatilho} />
                </Pressable>
                <TouchableOpacity style={s.btnRedondo} onPress={() => setFrente(f => !f)} disabled={gravando}>
                  <Ionicons name="camera-reverse-outline" size={26} color={gravando ? 'rgba(255,255,255,0.3)' : '#fff'} />
                </TouchableOpacity>
              </View>
            </View>
          </>
        )}
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  tela: { flex: 1, backgroundColor: '#000' },
  centro: { alignItems: 'center', justifyContent: 'center' },
  topo: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  btnRedondo: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  tempo: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.45)' },
  tempoTexto: { color: '#fff', fontWeight: '700', fontVariant: ['tabular-nums'] },
  baseCamera: { position: 'absolute', bottom: 0, left: 0, right: 0, alignItems: 'center' },
  dica: { color: '#fff', fontSize: 13, marginBottom: 14, textShadowColor: '#000', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } },
  linha: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', alignSelf: 'stretch', paddingHorizontal: 32 },
  gatilhoFora: { width: 80, height: 80, borderRadius: 40, borderWidth: 5, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  gatilho: { width: 62, height: 62, borderRadius: 31, backgroundColor: 'rgba(255,255,255,0.25)' },
  gatilhoGravando: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#E53935' },
  base: { position: 'absolute', bottom: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24 },
  botaoTexto: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(0,0,0,0.45)', paddingHorizontal: 16, paddingVertical: 11, borderRadius: 22 },
  botaoTextoTxt: { color: '#fff', fontWeight: '800', fontSize: 15 },
  enviar: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#00A884', alignItems: 'center', justifyContent: 'center' },
});
