# Interactive Bloom

Real-time studies for an interactive floral installation that runs in the browser. Each piece reacts to a mouse, a touch screen or a webcam, so a visitor walking past a screen or projection sets it in motion.

| Piece | What happens | Built with |
|---|---|---|
| **Drifting Petals** (`petals/`) | Mounds of pastel petals rest in a soft-lit room. Movement lifts the nearby petals into a swirl; the longer it lasts, the more petals join in. When the visitor leaves, the petals glide back to their own mounds. | Three.js (WebGL), instanced meshes, CPU particle physics |
| **Blooming Vines** (`vines/`) | Soft sage vines grow across a white wall. Buds near the visitor open into flowers, each playing a piano note, and close again a few seconds after the visitor moves on. Floor markers make a whole vine bloom in a wave. | Canvas 2D, Web Audio |

Both pieces share the same webcam motion detector and exhibition mode.

## Run locally

The pages use ES modules and the webcam, so they must be served over HTTP (opening the files directly will not work). Any static server will do:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>. Browsers only allow camera access on `localhost` or HTTPS.

Drifting Petals loads Three.js from a CDN, so the first load needs an internet connection.

## Controls

| Key | Action |
|---|---|
| `F` | Enter or leave exhibition mode (fullscreen, controls and cursor hidden) |
| `K` | Turn the webcam on or off |
| `N` | New vines (Blooming Vines) |
| `S` | Sound on or off (Blooming Vines) |
| `Esc` | Leave fullscreen |

In exhibition mode with the camera on, the mouse no longer counts as a visitor, so a cursor left on screen does not keep one area active.

## How it works

### Motion detection (`shared/motion.js`)

Frame differencing, no libraries:

1. The webcam frame is mirrored, shrunk to 64×48 pixels and turned grayscale.
2. It is compared with the previous frame and split into a 16×12 grid. A cell where enough pixels changed counts as movement.
3. Only cells close in strength to the strongest one are kept, and isolated weak cells are dropped. This keeps a waving hand from also triggering the swaying body beside it, and filters out camera noise.

It detects movement, not presence: a visitor who stands perfectly still fades out.

### Drifting Petals

- **Instancing:** 12,000 petals share one cupped-leaf geometry; the GPU draws it once per petal with its own position, rotation and colour.
- **Energy bands:** the scene is split into vertical bands. Movement in a band charges it over about two seconds and drains it over three. Energy widens the reach and lets heavier petals lift, so a passing visitor causes a ripple and a lingering one a storm.
- **Homing:** falling petals are pulled towards their own resting spot. A petal that lands on the wrong mound hops once more towards home, so the mounds keep their shape and colour.
- **Lighting:** strong ambient light, a soft sun with blurred shadow maps and no filmic tone mapping keep the palette pastel.

### Blooming Vines

- **Procedural vines:** sine-curved stems with alternating twigs, generated fresh on every load and drawn once into an offscreen layer.
- **Bud state machine:** `bud → opening → open → closing → bud`. A nearby visitor keeps renewing the open time.
- **Look:** the same pastel palette as Drifting Petals, with soft drop shadows instead of glow. Everything is drawn with normal blending, since additive blending would wash out to white on a light background.
- **Sound:** a synthesised piano limited to C major pentatonic (C4–C7), so overlapping notes stay consonant. Higher flowers play higher notes, panned by horizontal position, with at most three notes per 150 ms.
- **Idle mode:** after 12 seconds without visitors, an invisible "ghost" wanders the screen and keeps the vines softly blooming.

## Tuning

Every behaviour is driven by named constants at the top of each `main.js`:

| Constant | Piece | Effect |
|---|---|---|
| `N` | Petals | Number of petals |
| `LIFT_MIN`, `LIFT_MAX` | Petals | Share of petals that can lift at the start of movement and at full energy |
| `BUILD_TIME`, `COOL_TIME` | Petals | Seconds to charge and drain the energy |
| `LIFT_POWER`, `SPREAD` | Petals | How high and how wide petals fly |
| `GRAVITY`, `DRAG`, `HOME_PULL` | Petals | How the petals fall and find their way home |
| `HOLD_NEAR`, `HOLD_BURST` | Vines | How long flowers stay open near a visitor and after a click |
| `diff`, `minPixels`, `focus` | Both | Camera sensitivity (`MotionDetector` options) |

## Project structure

```
index.html        landing page linking both pieces
petals/           Drifting Petals (index.html, style.css, main.js)
vines/            Blooming Vines (index.html, style.css, main.js)
shared/
  motion.js       webcam motion detector
  ui.js           toast messages, fullscreen, exhibition mode, keyboard shortcuts
```

## Roadmap

- Presence detection with body segmentation, so a visitor who stands still is still seen
- More petal and flower shapes in the mounds
- Sound for Drifting Petals
- Testing on a projector: brightness, scale and line weight
- A port to TouchDesigner for multi-projector and depth-camera setups
