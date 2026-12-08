// @ts-check
// THE PILGRIM v3 — HomeLandscape (480x200) pixelcore prototype
// Default: "새벽의 종이" (Dawn Paper) · ?theme=dark: "달빛 밤" (Moonlit Night)
// Identical unlit world materials/forms/figure; only computed 2D lighting, sky and palette swap by theme.

import {
  createApp,
  setFrame,
  withUrlEnv,
  layerStack,
  bakeScene,
  buildPalette,
  registerPalette,
  rampFrom,
  litRamp,
  mixRamps,
  airRamps,
  keyLight,
  mergeEnv,
  hexToLinear,
  areasFromEmitters,
  Z,
  OCC_CAST,
  shapeRect,
  shapePoly,
  shapeEllipse,
  shapeOp,
  shapeEdge,
  formFlat,
  formPlane,
  formRound,
  formRelief,
  formBevel,
  formHeight,
  patternOf,
  patternSum,
  paintSurface,
  skyGradient,
  cloudField,
  starField,
  discBody,
  Plate,
  treeTrunk,
  crownMass,
  frameRock,
  frameLeaves,
  bakeOcclusion,
  bakeRim,
  bakeReflection,
  createBiped,
  VIEWS,
  hash2,
  valueNoise,
} from './engine/pixelcore.js';

const W = 480;
const H = 200;
const SEED = 1678;
const S = setFrame(W, H);

const PARAMS = new URLSearchParams(globalThis.location?.search ?? '');
const IS_DARK = PARAMS.get('theme') === 'dark';

// ---- Unlit mid-tone material ramps (dark -> light) ----
const SAGE = rampFrom([0x172318, 0x243626, 0x364f39, 0x4c6b4e, 0x678865, 0x89aa83], 6);
const STONE = rampFrom([0x2d2a23, 0x4b463b, 0x6b6456, 0x8b8373, 0xaba390, 0xccc4b0], 6);
const EARTH = rampFrom([0x312418, 0x4e3b28, 0x6e543a, 0x8d6e4e, 0xae8e6a, 0xcfaf8a], 6);
const BARK = rampFrom([0x1c140e, 0x332519, 0x4c3826, 0x674e37, 0x84674c], 5);
const COAT = rampFrom([0x142019, 0x22362a, 0x34503f, 0x4a6c57, 0x688c75], 5);
const CLOTH = rampFrom([0x1c1914, 0x322d24, 0x4c4539, 0x696151, 0x887f6d], 5);
const SKIN = rampFrom([0x3c2218, 0x744634, 0xac7658, 0xd8a480, 0xf2cfa8], 5);
const HAIR = rampFrom([0x140f0c, 0x292018, 0x453528, 0x66503e], 4);
const LANTERN = rampFrom([0x5a3812, 0x99631c, 0xd09536, 0xf0c464, 0xfce7a2], 5);
const WATER_TONE = rampFrom([0x223230, 0x384e4a, 0x56716a, 0x7b968d], 4);

const DAWN_SKY = [0xd8c3a5, 0xe2d0b4, 0xecddc4, 0xf3e8d4, 0xf7f0e2, 0xfbf7ee];
const NIGHT_SKY = [0x0c120f, 0x121b17, 0x18241e, 0x202e27, 0x283831, 0x32453d];
const SKY_TONES = IS_DARK ? NIGHT_SKY : DAWN_SKY;

// ---- Depth stack (5 planes: fore -> play -> mid -> far -> sky) ----
const stack = layerStack({
  planes: [
    { name: 'mid', depth: 0.25, parallax: 0.85, detail: 0.7 },
    { name: 'far', depth: 0.72, parallax: 0.55, detail: 0.42 },
  ],
  near: [{ name: 'fore', z: 0.20, parallax: 1.1 }],
  sky: true,
  light: false,
  haze: IS_DARK
    ? { color: 0x1b2924, from: 0.16, to: 0.62, floor: { near: 0.06, far: 0.24 }, hue: 0.4, form: 0.5, keepShade: 0.5 }
    : { preset: 'day', color: 0xe6d4ba, floor: { near: 0.09, far: 0.40 }, hue: 0.5, form: 0.5, keepShade: 0.5 },
});

// ---- Light environment per theme ----
const BASE_ENV = IS_DARK
  ? mergeEnv(
      {
        ambient: { near: [0.11, 0.14, 0.14], far: [0.16, 0.20, 0.21] },
        sun: { color: hexToLinear(0x8db2ca), intensity: 0.65, farShadow: 0.45 },
        gi: { sky: [0.06, 0.08, 0.10], emissiveGain: 2.2 },
        bloom: { threshold: 0.85, strength: 0.55, radius: 3, halo: 0 },
        lights: { dither: 0.015 },
        litClamp: 0.82,
        toe: 0.018,
      },
      keyLight({ azimuth: 132, elevation: 48, behind: false, caster: 34, actor: 18 }),
    )
  : mergeEnv(
      {
        ambient: { near: [0.22, 0.21, 0.18], far: [0.30, 0.29, 0.26] },
        sun: { color: hexToLinear(0xffe1b5), intensity: 1.25, farShadow: 0.35 },
        gi: { sky: [0.14, 0.14, 0.13], emissiveGain: 1.4 },
        bloom: { threshold: 0.94, strength: 0.28, radius: 2, halo: 0 },
        lights: { dither: 0.012 },
        litClamp: 1.0,
        toe: 0.015,
      },
      keyLight({ azimuth: 38, elevation: 25, behind: false, caster: 38, actor: 20 }),
    );

const ENV = withUrlEnv(stack.apply({ ...BASE_ENV, palette: 'pilgrim' }));

// ---- Lighting-aware palette construction (<= 256 colours, zero contour banding) ----
const LAMP_COL = hexToLinear(0xf5bf62);
const LAMP_AT = LAMP_COL.map((c) => c * (IS_DARK ? 1.15 : 0.28));
const SUN_MAX = ENV.sun.color.map((c) => c * ENV.sun.intensity * ((ENV.sun.face ?? 0.6) + (ENV.sun.wrap ?? 0.3) * 0.5));

const RAMPS = [
  SKY_TONES,
  SAGE,
  STONE,
  EARTH,
  BARK,
  COAT,
  CLOTH,
  SKIN,
  HAIR,
  LANTERN,
  WATER_TONE,
  // Sunlit & lamp-mixed ramps so large meadow/road/stone surfaces step smoothly without foreign hues
  ...mixRamps([SAGE, EARTH, STONE], [SUN_MAX], { fill: ENV.ambient.near, steps: 6, litClamp: ENV.litClamp }),
  ...mixRamps([SAGE, EARTH, STONE], [LAMP_AT], { fill: ENV.ambient.near, steps: 8, litClamp: ENV.litClamp }),
  litRamp(SAGE, SUN_MAX, {
    fill: ENV.ambient.far,
    steps: 6,
    litClamp: ENV.litClamp,
    fog: ENV.fog?.far ?? hexToLinear(IS_DARK ? 0x1b2924 : 0xe6d4ba),
    fogAmount: stack.planes[1].haze,
  }),
  litRamp(STONE, SUN_MAX, {
    fill: ENV.ambient.far,
    steps: 5,
    litClamp: ENV.litClamp,
    fog: ENV.fog?.far ?? hexToLinear(IS_DARK ? 0x1b2924 : 0xe6d4ba),
    fogAmount: stack.planes[1].haze,
  }),
  ...airRamps(SKY_TONES, ENV, { fogAt: [stack.planes[0].z, stack.planes[1].z] }),
];

const PAL = buildPalette({ ramps: RAMPS, grey: 6 });
registerPalette('pilgrim', PAL);

// ---- Scene Coordinates (480x200) ----
const HORIZON_Y = 118;
const PILGRIM_X = 152;
const PILGRIM_Y = 166;
const GATE_CX = 304;
const GATE_BASE_Y = 119;
const GATE_LAMP_POS = [GATE_CX, 88];

// ---- Pilgrim Figure (createBiped, H=26) + MOSES_STAFF & PRO_WISDOM_LAMP ----
const pilgrimFig = createBiped({
  H: 26,
  head: 0.28,
  build: 0.96,
  hem: 0.22,
  skin: SKIN,
  top: COAT,
  legs: CLOTH,
  shoes: BARK,
  hair: HAIR,
  outline: 0x161a14,
  belt: true,
  folds: 2,
  z: Z.HERO,
  name: 'pilgrim',
  parts: {
    pack: { ramp: CLOTH, layer: 'back' },
    hood: { ramp: COAT, layer: 'head' },
    staff: { ramp: BARK, base: 3, layer: 'front' },
    lampBody: { ramp: LANTERN, layer: 'front' },
    lampCore: { ramp: LANTERN, layer: 'front', emis: IS_DARK ? 120 : 95 },
  },
  add(fig, J, layer) {
    if (layer === 'back') {
      // Pilgrim traveler pack
      fig.solid(0.5);
      fig.ellipse(J.hipU - 3.2, J.hipV + 4.5, 2.2, 4.0, fig.part.pack);
      fig.solid(0);
    } else if (layer === 'head') {
      // Traveler hood/cap silhouette
      fig.solid(1);
      fig.ellipse(J.headU - 0.5, J.headV + 0.5, J.headR * 1.15, J.headR * 1.1, fig.part.hood);
      fig.solid(0);
    } else if (layer === 'front') {
      // MOSES_STAFF held diagonally forward/trailing with clear silhouette gap from cloak
      fig.capsule(-5.0, 0, -2.0, 24.5, 0.75, 0.75, fig.part.staff);
      // PRO_WISDOM_LAMP held forward in near hand
      const lu = J.handU[0] + 1.5;
      const lv = J.handV[0] - 2.0;
      fig.line(J.handU[0], J.handV[0], lu, lv + 1.5, fig.part.lampBody);
      fig.capsule(lu, lv - 1.2, lu, lv + 1.2, 1.4, 1.2, fig.part.lampBody);
      fig.ellipse(lu, lv, 0.8, 1.0, fig.part.lampCore);
    }
  },
});

pilgrimFig.pose.legs = 'walk';
pilgrimFig.pose.stride = 0.28;
pilgrimFig.pose.yaw = VIEWS.threeQuarter;
pilgrimFig.pose.turn = 1;
// Near hand forward carrying lantern; far hand raised slightly holding staff
pilgrimFig.pose.hands[0] = 6.5;
pilgrimFig.pose.hands[1] = 13.5;
pilgrimFig.pose.hands[2] = 3.5;
pilgrimFig.pose.hands[3] = 14.5;
pilgrimFig.build();

const LANTERN_OFFSET = [0, 0];
pilgrimFig.at(pilgrimFig.pose.hands[0] + 1.5, pilgrimFig.pose.hands[1] - 2.0, LANTERN_OFFSET);
const PILGRIM_LAMP_POS = [
  Math.round(PILGRIM_X + LANTERN_OFFSET[0]),
  Math.round(PILGRIM_Y + LANTERN_OFFSET[1]),
];

// ---- Baked Stages (5 Depth Planes) ----
const stages = [
  {
    name: 'sky',
    paint(ctx) {
      const sky = ctx.layers.sky;
      if (IS_DARK) {
        skyGradient(sky, 0, 0, W, H, SKY_TONES, {
          seed: SEED,
          curve: 1.1,
          glow: { x: 84, y: 30, r: 120, ry: 72, steps: 1 },
        });
        starField(sky, 0, 0, W, 92, [0x8ea6a2, 0xcad6ca, 0xf2e4ba], {
          density: 0.0022,
          seed: SEED + 5,
        });
        discBody(sky, 92, 34, 11, [0x4c6264, 0x8ea6ad, 0xcad9d6, 0xedf4ec], {
          phase: 0.35,
          seed: SEED + 8,
        });
      } else {
        skyGradient(sky, 0, 0, W, H, SKY_TONES, {
          seed: SEED,
          curve: 1.05,
          glow: { x: 392, y: 108, r: 170, ry: 82, steps: 3 },
        });
        const P = new Plate(W, H);
        cloudField(P, {
          top: 4,
          bottom: 84,
          cover: 0.44,
          cell: [60, 13],
          tones: { shade: 1, body: 2, lit: 4, rim: 5 },
          light: [1, -0.35],
          seed: SEED + 3,
        });
        P.flush(sky, DAWN_SKY);
      }
    },
  },
  {
    name: 'far',
    paint(ctx) {
      const far = ctx.layers.far;
      const farSpec = stack.planes[1];
      const ridgePts = [
        [0, 88], [38, 66], [76, 78], [116, 56], [164, 72],
        [208, 48], [254, 68], [300, 54], [344, 70], [390, 58],
        [436, 67], [480, 55], [480, 128], [0, 128],
      ];
      const ridgeShape = shapeEdge(shapePoly(ridgePts), { kind: 'wobble', amp: 2, cell: 12, seed: SEED + 11, sides: 'top' });
      paintSurface(
        far,
        ridgeShape,
        formRelief({ shape: ridgeShape, round: 14, bumps: [[0.05, 4.5], [0.14, 1.8]], seed: SEED + 11 }),
        {
          ramp: SAGE,
          body: 2,
          detail: farSpec.detail,
          pattern: patternOf('marks', { cell: 10, seed: SEED + 11 }),
          occ: 0,
        },
        { z: farSpec.z },
      );

      // Celestial City silhouette firmly rooted behind mid hills
      const cityPoly = shapePoly([
        [360, 84], [368, 84], [368, 66], [378, 66], [380, 54], [388, 54],
        [390, 66], [398, 66], [400, 42], [406, 36], [412, 42], [414, 62],
        [424, 62], [426, 48], [435, 48], [437, 68], [448, 68], [448, 112], [360, 112],
      ]);
      paintSurface(
        far,
        cityPoly,
        formRelief({ shape: cityPoly, round: 8, seed: SEED + 15 }),
        {
          ramp: STONE,
          body: 3,
          detail: farSpec.detail,
          pattern: patternOf('courses', { cell: [8, 4], seed: SEED + 15 }),
          occ: 0,
        },
        { z: farSpec.z - 0.008 },
      );

      // Tiny warm city windows
      const cityWinPositions = [
        [404, 48, 3, 4],
        [383, 60, 2, 3],
        [430, 56, 2, 4],
      ];
      for (const [wx, wy, ww, wh] of cityWinPositions) {
        paintSurface(
          far,
          shapeRect(wx, wy, ww, wh),
          formFlat(),
          { ramp: LANTERN, body: 4, emis: IS_DARK ? 115 : 95, occ: 0 },
          { z: farSpec.z - 0.012 },
        );
      }

      bakeRim(far, {
        dir: ENV.sun.dir,
        color: IS_DARK ? 0x7da4be : 0xffe4b8,
        plane: true,
        width: 1,
        flank: 6,
        steps: 2,
        amount: 0.45,
        zMin: farSpec.z - 0.02,
        zMax: farSpec.z + 0.02,
      });
    },
  },
  {
    name: 'mid',
    paint(ctx) {
      const mid = ctx.layers.mid;
      const midSpec = stack.planes[0];
      const hillPts = [
        [0, 104], [48, 92], [108, 100], [168, 86], [232, 96],
        [296, 84], [358, 95], [422, 87], [480, 96], [480, 144], [0, 144],
      ];
      const hillShape = shapeEdge(shapePoly(hillPts), { kind: 'wobble', amp: 2, cell: 10, seed: SEED + 21, sides: 'top' });
      paintSurface(
        mid,
        hillShape,
        formRelief({ shape: hillShape, round: 18, bumps: [[0.04, 3.8], [0.10, 1.5]], seed: SEED + 21 }),
        {
          ramp: SAGE,
          body: 2,
          detail: midSpec.detail,
          pattern: patternOf('marks', { cell: 14, vary: 0.16, seed: SEED + 21 }),
          wear: 0.12,
          occ: 0,
        },
        { z: midSpec.z },
      );

      // Wicket Gate ("좁은 문") stone arch structure at [GATE_CX, GATE_BASE_Y]
      const gateOuter = shapePoly([
        [GATE_CX - 20, GATE_BASE_Y],
        [GATE_CX - 20, GATE_BASE_Y - 30],
        [GATE_CX - 23, GATE_BASE_Y - 32],
        [GATE_CX, GATE_BASE_Y - 43],
        [GATE_CX + 23, GATE_BASE_Y - 32],
        [GATE_CX + 20, GATE_BASE_Y - 30],
        [GATE_CX + 20, GATE_BASE_Y],
      ]);
      const archVoid = shapeOp(
        shapeRect(GATE_CX - 8, GATE_BASE_Y - 19, 16, 20),
        shapeEllipse(GATE_CX, GATE_BASE_Y - 19, 8, 8),
        'or',
      );
      const gateBody = shapeOp(gateOuter, archVoid, 'sub');

      paintSurface(
        mid,
        gateBody,
        formBevel(gateBody, { width: 3, profile: 'chamfer', tilt: 0.65 }),
        {
          ramp: STONE,
          body: 3,
          detail: 0.9,
          pattern: patternOf('courses', { cell: [8, 4], seed: SEED + 25 }),
          wear: 0.2,
          occ: 0,
        },
        { z: midSpec.z - 0.01 },
      );

      // Dark arch recess behind the gate opening
      paintSurface(
        mid,
        archVoid,
        formFlat(),
        { ramp: STONE, body: 0, occ: 0 },
        { z: midSpec.z - 0.004 },
      );

      // Hanging lantern under the Wicket Gate arch
      paintSurface(
        mid,
        shapeRect(GATE_CX - 1, GATE_BASE_Y - 31, 3, 5),
        formFlat(),
        { ramp: LANTERN, body: 4, emis: IS_DARK ? 122 : 102, occ: 0 },
        { z: midSpec.z - 0.016 },
      );

      // Occlusion around gate base & left flank so gate silhouette stands off mid_hills at 1x
      bakeOcclusion(mid, { x: GATE_CX - 28, y: GATE_BASE_Y - 46, w: 56, h: 50, radius: 5, strength: 0.72 });
      bakeRim(mid, {
        dir: ENV.sun.dir,
        color: IS_DARK ? 0x89adc6 : 0xffe4b8,
        plane: true,
        width: 1,
        flank: 6,
        steps: 2,
        amount: 0.5,
        zMin: midSpec.z - 0.02,
        zMax: midSpec.z + 0.02,
      });
    },
  },
  {
    name: 'play',
    paint(ctx) {
      const play = ctx.layers.surface;

      // 1. Receding organically undulating meadow ground plane (non-periodic valueNoise swells)
      const meadowShape = shapeRect(0, HORIZON_Y, W, H - HORIZON_Y);
      const meadowForm = formHeight(formPlane({ origin: [240, H - 1], pitch: 66, horizon: HORIZON_Y }), {
        height: (u, v) =>
          16.0 * (valueNoise(u * 0.011, v * 0.011, SEED + 70) - 0.5) +
          7.0 * (valueNoise(u * 0.026, v * 0.022, SEED + 71) - 0.5),
        gain: 2.2,
        facets: 6,
      });
      paintSurface(
        play,
        meadowShape,
        meadowForm,
        {
          ramp: SAGE,
          body: 2,
          pattern: patternOf('streaks', { along: 'u', cell: [28, 6], vary: 0.14, seed: SEED + 31 }),
          wear: 0,
          occ: 0,
        },
        { z: Z.SURFACE },
      );

      // 2. Winding stone-and-earth Pilgrim Road from bottom-left to Wicket Gate
      const roadPoly = shapePoly([
        [44, H],
        [124, 174],
        [192, 149],
        [248, 132],
        [GATE_CX - 8, HORIZON_Y],
        [GATE_CX + 8, HORIZON_Y],
        [264, 136],
        [218, 158],
        [176, 184],
        [168, H],
      ]);
      const roadShape = shapeEdge(roadPoly, { kind: 'wobble', amp: 1.5, cell: 8, seed: SEED + 33 });
      const roadForm = formHeight(formPlane({ origin: [140, H], pitch: 66, yaw: -8, horizon: HORIZON_Y }), {
        height: (u, v) => 10.0 * (valueNoise(u * 0.014, v * 0.014, SEED + 73) - 0.5),
        gain: 1.8,
        facets: 6,
      });
      paintSurface(
        play,
        roadShape,
        roadForm,
        {
          ramp: EARTH,
          body: 3,
          pattern: patternOf('streaks', { along: 'u', cell: [22, 6], vary: 0.12, seed: SEED + 33 }),
          wear: 0,
          occ: 0,
        },
        { z: Z.SURFACE - 0.004 },
      );

      // 3. Calm wayside stream with soft sky-tinted water
      const streamPoly = shapePoly([
        [342, 145], [362, 134], [386, 142], [430, 168],
        [454, H], [392, H], [358, 166],
      ]);
      paintSurface(
        play,
        streamPoly,
        formPlane({ origin: [380, 176], pitch: 72, horizon: HORIZON_Y }),
        {
          ramp: IS_DARK ? WATER_TONE : [0x3c5452, 0x526d6a, 0x6c8882, 0x8aa49b],
          body: 2,
          pattern: patternOf('streaks', { along: 'u', cell: [24, 4], vary: 0.16, seed: SEED + 35 }),
          light: { reflect: 0.3, receive: 0.7, gloss: 0.65 },
          occ: 0,
        },
        { z: Z.SURFACE - 0.006 },
      );

      // 4. Wayside stone milestone beside the road (Z.ACTOR is nearer than Z.SURFACE)
      const mileShape = shapeEdge(shapePoly([[220, 154], [220, 139], [226, 135], [232, 139], [232, 154]]), {
        kind: 'chip',
        amp: 1,
        cell: 4,
        seed: SEED + 37,
      });
      paintSurface(
        play,
        mileShape,
        formBevel(mileShape, { width: 2, profile: 'chamfer', tilt: 0.7 }),
        {
          ramp: STONE,
          body: 3,
          pattern: patternOf('marks', { cell: 4, seed: SEED + 37 }),
          occ: OCC_CAST,
        },
        { z: Z.ACTOR },
      );

      // 5. Left cypress/pine grove & right roadside tree (Z.ACTOR so trunks sit in front of Z.SURFACE)
      const trees = [
        { x: 52, y: 152, h: 52, w: 6, rx: 22, ry: 20, flat: 0.35, seed: SEED + 41 },
        { x: 84, y: 146, h: 42, w: 5, rx: 17, ry: 17, flat: 0.25, seed: SEED + 42 },
        { x: 382, y: 144, h: 44, w: 5, rx: 18, ry: 16, flat: 0.20, seed: SEED + 43 },
      ];
      for (const tr of trees) {
        play.brush({ z: Z.ACTOR, occ: OCC_CAST });
        const t = treeTrunk(play, {
          x: tr.x,
          y: tr.y,
          h: tr.h,
          w: tr.w,
          lean: (hash2(tr.x, 1, tr.seed) - 0.5) * 4,
          limbs: 3,
          knees: 2,
          ramp: BARK,
          body: 2,
          seed: tr.seed,
          surface: true,
        });
        play.brush({ z: Z.ACTOR - 0.012, occ: OCC_CAST });
        crownMass(play, {
          x: t.top[0],
          y: t.top[1] + 6,
          rx: tr.rx,
          ry: tr.ry,
          clumps: 5,
          flat: tr.flat,
          ramp: SAGE,
          body: 2,
          seed: tr.seed + 100,
        });
        for (let k = 0; k < t.tips.length; k += 2) {
          crownMass(play, {
            x: t.tips[k],
            y: t.tips[k + 1],
            rx: Math.round(tr.rx * 0.55),
            ry: Math.round(tr.ry * 0.5),
            clumps: 3,
            flat: tr.flat,
            ramp: SAGE,
            body: 3,
            seed: tr.seed + 200 + k,
          });
        }
      }

      // 6. Contact & crevice occlusion strictly around trees & milestone (keep meadow clean)
      bakeOcclusion(play, { x: 24, y: 80, w: 92, h: 80, radius: 4, strength: 0.5 });
      bakeOcclusion(play, { x: 214, y: 130, w: 26, h: 30, radius: 3, strength: 0.5 });
      bakeOcclusion(play, { x: 356, y: 88, w: 56, h: 64, radius: 4, strength: 0.5 });
    },
  },
  {
    name: 'fore',
    paint(ctx) {
      const fore = ctx.layers.fore;
      const foreZ = stack.layers.find((l) => l.name === 'fore')?.z ?? 0.20;
      fore.brush({ z: foreZ, occ: 0 });
      frameRock(fore, { x: 52, y: H, w: 140, h: 46, from: 'bottom', n: 8, lean: 0.22, ramp: SAGE, body: 1, seed: SEED + 51 });
      crownMass(fore, { x: 106, y: H - 8, rx: 58, ry: 24, clumps: 5, marks: 0, ramp: SAGE, body: 1, seed: SEED + 52 });
      crownMass(fore, { x: 28, y: H - 30, rx: 34, ry: 18, clumps: 4, marks: 0, ramp: SAGE, body: 1, seed: SEED + 55 });
      frameRock(fore, { x: W - 52, y: H, w: 144, h: 44, from: 'bottom', n: 8, lean: -0.22, ramp: SAGE, body: 1, seed: SEED + 53 });
      crownMass(fore, { x: W - 110, y: H - 8, rx: 60, ry: 23, clumps: 5, marks: 0, ramp: SAGE, body: 1, seed: SEED + 54 });
      crownMass(fore, { x: W - 28, y: H - 28, rx: 34, ry: 17, clumps: 4, marks: 0, ramp: SAGE, body: 1, seed: SEED + 56 });
    },
  },
];

// ---- Scene Definition ----
let dynamicLights = [];
const scene = (app) => {
  return {
    camera: { x: 0, y: 0 },
    enter() {
      const baked = bakeScene({
        layers: stack.layers,
        stages,
        view: [W, H],
        size: [W, H],
        seed: SEED,
      });
      app.renderer.setEnvironment(ENV);
      app.renderer.preloadPalette('pilgrim');
      app.setLayers(baked);

      // Derive rigid area-light spills from far/mid emitters + live point lights
      const farSpills = areasFromEmitters(baked.buffers.far, { max: 3, parallax: stack.planes[1].parallax });
      const midSpills = areasFromEmitters(baked.buffers.mid, { max: 2, parallax: stack.planes[0].parallax });
      app.renderer.setEnvironment({ ...ENV, areas: [...farSpills, ...midSpills] });

      dynamicLights = [
        {
          name: 'pilgrimLantern',
          x: PILGRIM_LAMP_POS[0],
          y: PILGRIM_LAMP_POS[1],
          z: Z.HERO,
          radius: IS_DARK ? 52 : 24,
          color: hexToLinear(0xf7c96d),
          intensity: IS_DARK ? 1.15 : 0.26,
          kind: 'point',
          soft: true,
          important: true,
        },
        {
          name: 'gateLantern',
          x: GATE_LAMP_POS[0],
          y: GATE_LAMP_POS[1],
          z: stack.planes[0].z,
          radius: IS_DARK ? 54 : 30,
          color: hexToLinear(0xf3bc62),
          intensity: IS_DARK ? 1.15 : 0.35,
          kind: 'point',
          soft: true,
        },
      ];
    },
    render(r) {
      pilgrimFig.draw(r, PILGRIM_X, PILGRIM_Y, Z.HERO, 'pilgrim');
      for (const l of dynamicLights) r.addLight(l);
    },
    inspect: () => ({
      theme: IS_DARK ? 'dark' : 'light',
      paletteCount: PAL.length,
      lamps: dynamicLights.length,
      pilgrimHeight: 26,
    }),
    boxes: () => [
      { name: 'pilgrim', x: PILGRIM_X - 10, y: PILGRIM_Y - 28, w: 22, h: 30 },
      { name: 'gate', x: GATE_CX - 24, y: GATE_BASE_Y - 44, w: 48, h: 46 },
      { name: 'city', x: 358, y: 34, w: 94, h: 56 },
    ],
  };
};

const app = await createApp({
  canvas: /** @type {HTMLCanvasElement} */ (document.getElementById('view')),
  width: W,
  height: H,
  seed: SEED,
  rendererOptions: { depth: stack.depth },
  scenes: { main: scene },
  initial: 'main',
});

const px = /** @type {any} */ (globalThis).__px;
if (px) px.lights = () => dynamicLights;
app.start();
