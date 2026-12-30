# Analizador de pistas

[English](README.en.md) · **Abrir la app: https://donmed00.github.io/analizador-de-pistas/**

App web para DJ que comprueba la calidad real de tu música. Funciona en el navegador: **las canciones no se suben a ningún sitio**, todo se analiza en tu ordenador.

- **Analizar carpeta:** calidad real (detecta falsos 320 y WAV/FLAC hechos desde un MP3), volumen en LUFS, pico real, BPM, tonalidad Camelot y espectrograma.
- **Comparar descargas:** reconoce cada descarga por cómo suena, dice si es mejor que la que ya tienes y la sustituye. La antigua se guarda en `_Sustituidas`.

## Cómo se usa

Abre la página en **Chrome o Edge** en un ordenador, elige una carpeta y pulsa «Analizar». Con el botón «Instalar» se queda como una app con su icono y después funciona sin internet. En otros navegadores solo se puede analizar.

Lee MP3, WAV, FLAC, AIFF, M4A, OGG y Opus. No lee WMA, y salta los archivos de más de 25 minutos.

## Estilos

El selector «Estilo» solo cambia el BPM: hace que busque el tempo dentro del rango de ese estilo. Hay rangos para drum and bass, breakbeat, techno, hard techno, house, trance, UK garage, dubstep y hip hop. Para carpetas mezcladas, deja «Varios estilos».

## Programa para Windows

[Descargar la última versión](https://github.com/donmed00/analizador-de-pistas/releases/latest). Analiza tu música, compara descargas y, además, puede buscar en Soulseek una versión mejor de las canciones que suenan mal. Para eso necesita [slskd](https://github.com/slskd/slskd) y una cuenta de Soulseek; los pasos están en `LEEME.txt`. Úsalo con música que tengas derecho a descargar. Este proyecto no es oficial de Soulseek ni de slskd.

## Fiabilidad

Medida con una biblioteca de drum and bass y breakbeat:

| Dato | Resultado |
|---|---|
| Falsos 320 hechos desde MP3 de 128, 160, 192 y 256 o AAC de 128 | 220 de 220 detectados, 0 falsas alarmas en 44 |
| Audio pasado por Opus a 128, como el de YouTube | Avisa en 183 de 207; también en 10 de 464 canciones sin convertir |
| BPM frente a rekordbox | 99 % de 672 pistas (±0,5) |
| BPM con el estilo «Breakbeat» | 209 de 209 breakbeats entre 110 y 150 BPM |
| Tonalidad frente a rekordbox | 80 % exacta |

Los rangos de los demás estilos son los habituales y no se han medido. Las conversiones de prueba se hicieron con ffmpeg. «Buena» significa «sin señales de conversión», no es una garantía. Si un resultado es dudoso, escucha la canción antes de borrar nada.

## Código

JavaScript sin compilar: `js/engine.js` tiene los cálculos, `js/worker.js` los ejecuta en segundo plano y `js/app.js` es la interfaz. Para probarlo en local hace falta un servidor (`python -m http.server`). Los componentes de otros autores están en [LICENCIAS.md](LICENCIAS.md).
