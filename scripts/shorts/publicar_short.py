#!/usr/bin/env python3
"""
Shorts dos grupos (Peniel Church App, 12/11/2026) — roda no GitHub Actions.

1. Pede à Edge Function `shorts-trabalho` os dados do vídeo, o link (1 h) e um
   token do YouTube (1 h). O repositório é público: nenhum segredo aparece no
   log (o token é mascarado).
2. Prepara o vídeo (10/12/2026 — igual para todos os grupos):
   - em pé → 1080x1920, o vídeo ocupa a tela toda (sem moldura nem fundo),
     qualquer duração. Até 3 min sobe como Short;
   - deitado/quadrado → mantém o formato, até 1080p (sem moldura).
3. Legenda automática (faster-whisper, modelo "small") gravada no vídeo:
   no máximo 3 linhas, letra menor; frase longa vira vários blocos.
4. Sem arte (04/12/2026): o vídeo sai limpo, só com a legenda (menor). O
   título vai só no YouTube, que já mostra embaixo do vídeo.
5. Sobe para o YouTube (com #Shorts quando é Short) e põe na playlist do grupo.
6. Avisa o app (concluir) — ou o erro.
"""
import json
import os
import subprocess
import sys
import textwrap
import urllib.request

SUPABASE_URL = os.environ['SUPABASE_URL'].rstrip('/')
# .strip(): a chave colada no GitHub pode vir com quebra de linha no fim.
SEGREDO = os.environ['SHORTS_SEGREDO'].strip()
SHORT_ID = os.environ['SHORT_ID']
BALCAO = f'{SUPABASE_URL}/functions/v1/shorts-trabalho'
FONTE = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'

GRUPOS = {
    'jovens': ('Peniel Alive', '7B3FE4'),
    'mulheres': ('Mulheres', 'E64C93'),
    'homens': ('Homens', '2B6CB0'),
    'estudo_biblico': ('Estudo Bíblico', '1F8A70'),
    'infantil': ('Peniel Kids', 'F2B705'),
    # Shorts dos pastores na aba Mídia (12/11/2026).
    'geral': ('Peniel Church', '534AB7'),
}


def balcao(dados: dict) -> dict:
    req = urllib.request.Request(BALCAO, data=json.dumps(dados).encode(), method='POST',
                                 headers={'Content-Type': 'application/json', 'x-shorts-segredo': SEGREDO})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode())


def rodar(cmd: list[str]):
    print('$', ' '.join(c if len(c) < 120 else c[:117] + '...' for c in cmd), flush=True)
    subprocess.run(cmd, check=True)


def sondar(caminho: str) -> dict:
    out = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries',
                          'stream=width,height:stream_tags=rotate:stream_side_data=rotation:format=duration',
                          '-of', 'json', caminho], capture_output=True, text=True, check=True).stdout
    j = json.loads(out)
    s = j['streams'][0]
    w, h = int(s['width']), int(s['height'])
    rot = 0
    try:
        rot = int(s.get('tags', {}).get('rotate', 0))
    except ValueError:
        pass
    for sd in s.get('side_data_list', []) or []:
        if 'rotation' in sd:
            rot = int(sd['rotation'])
    if abs(rot) in (90, 270):
        w, h = h, w
    return {'w': w, 'h': h, 'dur': float(j['format'].get('duration', 0) or 0)}


def blocos_de_legenda(texto: str, ini: float, fim: float, largura: int, max_linhas: int = 3):
    """Quebra a fala em blocos de até `max_linhas` linhas (10/12/2026). Antes a
    fala longa era cortada em 2 linhas (sumiam palavras) ou o libass quebrava
    sozinho em 4–5 linhas. O tempo é dividido pelo tamanho de cada bloco."""
    linhas = textwrap.wrap(texto, largura)
    grupos = [linhas[i:i + max_linhas] for i in range(0, len(linhas), max_linhas)] or [[texto]]
    total = sum(len(' '.join(g)) for g in grupos) or 1
    t = ini
    for g in grupos:
        dur = (fim - ini) * len(' '.join(g)) / total
        yield t, t + dur, g
        t += dur


def legenda_srt(video: str, srt: str, largura: int):
    from faster_whisper import WhisperModel
    modelo = WhisperModel('small', device='cpu', compute_type='int8')
    segs, info = modelo.transcribe(video, vad_filter=True, beam_size=1)
    print(f'idioma detectado: {info.language} ({info.language_probability:.2f})', flush=True)

    def ts(t):
        h, r = divmod(t, 3600)
        m, s = divmod(r, 60)
        return f'{int(h):02}:{int(m):02}:{int(s):02},{int((s - int(s)) * 1000):03}'

    n = 0
    with open(srt, 'w', encoding='utf-8') as f:
        for seg in segs:
            texto = seg.text.strip()
            if not texto:
                continue
            for ini, fim, linhas in blocos_de_legenda(texto, seg.start, seg.end, largura):
                n += 1
                f.write(f'{n}\n{ts(ini)} --> {ts(fim)}\n' + '\n'.join(linhas) + '\n\n')
    return n


def em_pe(info: dict) -> bool:
    return info['h'] > info['w']


def esc(caminho: str) -> str:
    # caminho dentro de filtro do ffmpeg
    return caminho.replace('\\', '\\\\').replace(':', '\\:').replace("'", "\\'")


def montar(entrada: str, saida: str, v: dict, info: dict, srt: str | None):
    grupo_nome, _cor = GRUPOS.get(v['grupo'], (v['grupo'].capitalize(), '534AB7'))
    vertical = em_pe(info)
    # Short = em pé e até 3 min. Sem arte, sem moldura, sem fundo desfocado:
    # só o vídeo ocupando o quadro (Marcos, 04/12 e 10/12/2026).
    short = vertical and (v.get('duracao_s') or info['dur']) <= 180
    if vertical:
        base = '[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1[v0]'
    else:
        H = min(1080, info['h'] - info['h'] % 2)
        base = f'[0:v]scale=-2:{H},setsar=1[v0]'
    filtros = [base]
    atual = 'v0'
    if srt:
        # Tamanho em unidades do libass (altura de referência 288). Em pé:
        # ~49 px numa tela de 1920, a 320 px do fim da tela (22/12/2026: letra
        # ~30% maior, bloco mais largo e mais embaixo, sem encostar no título
        # do YouTube); deitado: ~45 px numa de 1080 (22/12/2026: 40% maior). WrapStyle=2:
        # o libass não quebra sozinho — as linhas (no máximo 3) vêm prontas.
        estilo = ('FontName=DejaVu Sans,Bold=1,FontSize=' + ('7.3' if vertical else '12') + ',PrimaryColour=&H00FFFFFF,'
                  'OutlineColour=&H00000000,BackColour=&H99000000,BorderStyle=4,Outline=0,Shadow=0,Alignment=2,'
                  'WrapStyle=2,MarginL=20,MarginR=20,MarginV=' + ('48' if vertical else '18'))
        filtros.append(f"[{atual}]subtitles='{esc(srt)}':force_style='{estilo}'[v2]")
        atual = 'v2'
    rodar(['ffmpeg', '-y', '-i', entrada, '-filter_complex', ';'.join(filtros), '-map', f'[{atual}]', '-map', '0:a?',
           '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '30',
           '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-movflags', '+faststart', saida])
    return short, grupo_nome


def youtube_upload(arquivo: str, token: str, titulo: str, descricao: str) -> str:
    import requests
    meta = {
        'snippet': {'title': titulo[:100], 'description': descricao[:4900], 'categoryId': '29',
                    'defaultLanguage': 'pt-BR', 'defaultAudioLanguage': 'pt-BR',
                    'tags': ['Peniel Church', 'Reading', 'igreja', 'Shorts']},
        'status': {'privacyStatus': 'public', 'selfDeclaredMadeForKids': False, 'embeddable': True},
    }
    r = requests.post('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
                      headers={'Authorization': f'Bearer {token}', 'Content-Type': 'application/json; charset=UTF-8',
                               'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': str(os.path.getsize(arquivo))},
                      data=json.dumps(meta), timeout=60)
    r.raise_for_status()
    destino = r.headers['Location']
    with open(arquivo, 'rb') as f:
        up = requests.put(destino, data=f, headers={'Authorization': f'Bearer {token}', 'Content-Type': 'video/mp4'}, timeout=1800)
    up.raise_for_status()
    vid = up.json()
    print('YouTube:', vid.get('id'), vid.get('status', {}).get('privacyStatus'),
          vid.get('status', {}).get('uploadStatus'), flush=True)
    return vid['id']


def playlist(token: str, playlist_id: str, video_id: str):
    import requests
    r = requests.post('https://www.googleapis.com/youtube/v3/playlistItems?part=snippet',
                      headers={'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'},
                      data=json.dumps({'snippet': {'playlistId': playlist_id,
                                                   'resourceId': {'kind': 'youtube#video', 'videoId': video_id}}}), timeout=60)
    if not r.ok:
        print('aviso: não entrou na playlist:', r.status_code, r.text[:200], flush=True)


def main():
    dados = balcao({'acao': 'iniciar', 'id': SHORT_ID})
    if 'error' in dados:
        print('não iniciou:', dados['error'])
        sys.exit(1)
    token = dados['youtube_token']
    print(f'::add-mask::{token}', flush=True)
    v = dados['video']
    try:
        urllib.request.urlretrieve(dados['video_url'], 'entrada.mp4')
        info = sondar('entrada.mp4')
        print('vídeo:', info, flush=True)
        srt = None
        if v.get('legendas', True):
            # Caracteres por linha: em pé 28, deitado 42 (cabe com folga).
            if legenda_srt('entrada.mp4', 'legenda.srt', 28 if em_pe(info) else 42) > 0:
                srt = os.path.abspath('legenda.srt')
        short, grupo_nome = montar('entrada.mp4', 'saida.mp4', v, info, srt)
        titulo = (v['titulo'] or 'Peniel Church').strip()
        if short and '#shorts' not in titulo.lower():
            titulo = f'{titulo} #Shorts'
        descricao = '\n'.join(x for x in [
            v.get('subtitulo') or '',
            '',
            f'{grupo_nome} · Peniel Church (Reading, UK)',
            'Baixe o app da igreja: https://app.penielchurch.org.uk',
        ] if x is not None)
        vid = youtube_upload('saida.mp4', token, titulo, descricao)
        if dados.get('playlist_id'):
            playlist(token, dados['playlist_id'], vid)
        balcao({'acao': 'concluir', 'id': SHORT_ID, 'youtube_id': vid})
        print('PUBLICADO', vid, flush=True)
    except Exception as e:  # noqa: BLE001
        msg = str(e)[:400]
        print('ERRO:', msg, flush=True)
        try:
            balcao({'acao': 'erro', 'id': SHORT_ID, 'erro': msg})
        finally:
            sys.exit(1)


if __name__ == '__main__':
    main()
