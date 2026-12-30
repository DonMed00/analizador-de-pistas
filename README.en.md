# Track Analyzer

[Español](README.md) · **Open the app: https://donmed00.github.io/analizador-de-pistas/**

A web app for DJs that checks the real quality of your music. It runs in the browser: **your tracks are never uploaded**, everything is analyzed on your computer.

- **Analyze folder:** real quality (finds fake 320s and WAV/FLAC files made from an MP3), loudness in LUFS, true peak, BPM, Camelot key and spectrogram.
- **Compare downloads:** recognizes each download by how it sounds, tells you whether it is better than the one you have, and replaces it. The old one is kept in `_Replaced`.

## How to use it

Open the page in **Chrome or Edge** on a computer, choose a folder and press “Analyze”. The “Install” button gives it its own icon and window, and it then works offline. Other browsers can only analyze.

Reads MP3, WAV, FLAC, AIFF, M4A, OGG and Opus. It does not read WMA and skips files longer than 25 minutes.

## Windows app

[Download the latest version](https://github.com/donmed00/analizador-de-pistas/releases/latest) (in Spanish and English). It analyzes your music, compares downloads and can also look for a better version of poor-sounding tracks on Soulseek. That part needs [slskd](https://github.com/slskd/slskd) and a Soulseek account. Use it with music you have the right to download. This project is not affiliated with Soulseek or slskd.

## Styles

The “Style” menu only affects BPM: it looks for the tempo within that style’s range. There are ranges for drum and bass, breakbeat, techno, hard techno, house, trance, UK garage, dubstep and hip hop. For mixed folders, leave “Mixed styles”.

## Reliability

Measured on a drum and bass and breakbeat library:

| Measure | Result |
|---|---|
| Fake 320s made from 128, 160, 192 and 256 MP3 or 128 AAC | 220 of 220 found, 0 false alarms in 44 |
| Audio passed through 128 Opus, like YouTube’s | Warns on 183 of 207; also on 10 of 464 unconverted tracks |
| BPM against rekordbox | 99% of 672 tracks (±0.5) |
| BPM with the “Breakbeat” style | 209 of 209 breakbeats between 110 and 150 BPM |
| Key against rekordbox | 80% exact |

Ranges for the other styles are the usual ones and were not measured. Test conversions were made with ffmpeg. “Good” means “no signs of conversion”; it is not a guarantee. If a result is doubtful, listen to the track before deleting anything.

Third-party components are listed in [LICENCIAS.md](LICENCIAS.md).
