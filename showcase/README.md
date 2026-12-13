# Vouch showcase

Edit the seven scenes in `film.py`. Keep scene lengths in `render.sh` and cues in [Presenter.md](Presenter.md) in sync. Run `npm ci` from the repository root first to install the font sources.

The render is silent. The final music mix used a separate local copy of `verclub_music-technology-550887.mp3` at −14.6 dB with a 1-second fade-in and a 3.5-second fade-out. The music and rendered videos are excluded from Git.

## Render locally

Use Bash, Python 3.13, uv, FFmpeg with libx264, and Cairo and Pango development libraries. The font conversion step reads Geist and JetBrains Mono from the existing root npm install. No app services, keys or network transactions are required to render.

From this directory run

```sh
uv venv --python 3.13
uv pip install -r requirements.txt
bash render.sh preview
bash render.sh final
```

The preview writes `preview/Vouch.mp4` at 480p15. The final build renders four scenes at a time, normalizes clip lengths and joins the 1080p60 clips into `Vouch.mp4`. To iterate on a single scene use e.g. `bash render.sh preview Prove`. A filtered render only updates the individual clips.

## Demo context

The UI is a vector reconstruction with illustrative data and compressed timing. The [prototype](../README.md#5-what-works-today) uses Midnight Preprod and simulated SMS delivery.
