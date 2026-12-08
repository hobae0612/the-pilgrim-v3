# Decisions

- **Deliverable:** still — HomeLandscape technical spike (480×200, Light "새벽의 종이" & Dark "?theme=dark" 달빛 밤 2D 실시간 조명 전환 검증). Hand over `shots/home-dawn-1x.png`, `shots/home-dawn-2x.png`, `shots/home-night-1x.png`, `shots/home-night-2x.png`, `main.js`, `DECISIONS.md`.
- **Budget:** 30 min (first version by min 11–14, look rounds until min 24, final capture by min 30).
- **Frame:** 480×200 internal art-px (Wide HomeLandscape aspect 12:5); displayed at integer scales 1×/2×/3×. Smallest named subject: pilgrim figure `26 px` tall (`0.13` of 200 px short side, well above 14 px floor) carrying a `1 px`-wide staff and `3×4 px` lantern. Camera locked `[0, 0]`, full `[1, 1]` scene.
- **Input:** Words only from THE PILGRIM v3 Design System ("새벽의 종이, 절제된 픽셀 순례") and `02-ux-and-pixelcore-world-design.md` §5.2 (`HomeLandscape`). Subject in one sentence: A solitary pilgrim with staff and lantern walking along a quiet stone-and-earth road toward the Wicket Gate and distant Celestial City under a calm dawn sky (or warm-lit moonlit night).
- **Planes:** 5 planes nearest to farthest:
  1. `fore` (`z ~0.20`): left/right lower foreground grass/stones, 2–3 dark sage tones (`0x1e2c20..0x2c3f2e`), broken silhouette, ~11% frame share, holds darkest dark.
  2. `play` (`z ~0.42`): receding pilgrim road, flanking meadow bank, wayside milestone, cypress clusters, `26 px` pilgrim (`HERO`) with staff & lantern.
  3. `mid` (`z ~0.62`): rolling sage hills + stone Wicket Gate arch with warm hanging lantern (`>15%` share).
  4. `far` (`z ~0.80`): distant mountain ridge + right-horizon Celestial City towers/walls with 2–3 tiny warm window lights (`~12%` share, high haze).
  5. `sky` (`z ~0.99`): layered dawn-paper sky bands (`#f5f1e8` → `#e6d3b6`) or deep forest night sky (`#131915` → `#243536`), holds lightest light.
- **Shapes:** 11 primary masses + pilgrim figure (`sky`, `mountain_ridge`, `city_walls`, `city_window_1..2`, `mid_hills`, `wicket_gate`, `gate_lantern`, `meadow_ground`, `pilgrim_road`, `milestone`, `trees_left`, `trees_right`, `pilgrim`, `fore_left`, `fore_right`). Broken `wobble`/`chip` organic edges on hills, trees, stones; recurring bush/cypress via seeded procedural variation.
- **Forms:** `sky` flat; `mountain_ridge` & `mid_hills` `relief`; `city_walls` & `wicket_gate` `flat`/`relief` with stone courses; `meadow_ground` & `pilgrim_road` receding `formPlane` with `horizon: 0.56`; `milestone` & `trees` `round`/`relief`; `pilgrim` via `createBiped`.
- **Materials:** Unlit mid-tone albedo ramps: warm paper/limestone (`0x6f6858..0xd2c7b2`), sage foliage (`0x263829..0x6e8b6a`), earth road (`0x5b4a36..0xb59c78`), pilgrim coat (`0x1b2b22..0x4d6c58`), brass lantern (`emis: 115`). All large surfaces >2.5% carry material patterns (`courses`, `clumps`, `marks`).
- **Light:**
  - Light mode (`default`, "새벽의 종이"): low dawn `keyLight` from right-horizon (`azimuth: 35`, `elevation: 22`, warm amber `#ffdcb0`, `intensity: 1.05`), soft warm fill (`near: 0.44, far: 0.54`), paper-gold haze (`#e8d7be`), subtle lantern glow.
  - Dark mode (`?theme=dark`, "달빛 밤"): cool moon `keyLight` from upper-left (`azimuth: 130`, `elevation: 52`, pale moon `#89a8be`, `intensity: 0.55`), deep forest fill (`near: 0.28, far: 0.36`), cool mist haze (`#1e2c28`), active warm point/soft lights on pilgrim lantern, wicket gate lantern, and city windows with controlled `bloom`.
- **Motion:** none: still (static deterministic capture spike; Light/Dark lighting switch via `?theme=dark`).
- **Palette:** ≤ 256 colours per mode built with `buildPalette` + `mixRamps` (`sky`, `stone`, `earth`, `sage`, `coat`, `skin`, `brass`) so lantern pools step cleanly without foreign hue rings; warm ochre/amber (`#d4a95c` / `#f5c770`) reserved as rare focal accent (< 3% of frame).
- **Anchor:** none
- **Regions to check:** `pilgrim` (reads at 1× with staff, cloak, lantern), `gate` (stone arch courses + lantern light), `city` (distant horizon towers + warm windows), `road` (receding ground perspective), `meadow` (sage clusters + dawn/moonlight shade).
- **Out of scope:** No sprite sheets, no painted light in albedo, no drawn bloom halos, no Bible text or UI buttons inside the canvas, no modern copyrighted Pilgrim's Progress illustrations copied.
