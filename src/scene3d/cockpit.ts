import * as THREE from "three";

/**
 * 电影级写实航天器驾驶舱与窗外实体舰艏外甲。
 *
 * 彻底告别简单几何体拼块感与刺眼泛光：
 * - 程序化烘焙深空星光反射环境贴图（envMap），赋予钛合金倒角、陶瓷防热瓦与金色 Kapton 隔热箔真实金属高光；
 * - 窗外舰艏为多层削切装甲舱体，嵌入凹槽机械舱（皱褶金色隔热箔 + 冷却管路 + 散热百叶 + 护栏）、
 *   四联装凹口 RCS 姿控喷口与纤细多节激光雷达/光学探杆；
 * - 舱内操作台采用深嵌遮光罩的高清 512×256 航电 MFD 显控屏、物理旋钮/拨动开关护栏、
 *   顶棚断路器背光面板与低饱和航空指示灯条，呈现《星际穿越》Ranger / NASA Orion 级硬科幻写实质感。
 */

export interface CelestialLightState {
  readonly env: "starfield" | "slingshotPlanet" | "blackHole" | "candidatePlanet";
  /** 黑洞拉近或天体接近权重（0..1，越靠近光强越强） */
  readonly proximity: number;
  /** 弹弓飞掠时行星相对飞船的横向方位（-1..1） */
  readonly slingOffsetX: number;
  readonly boostActive: boolean;
}

export interface CockpitLayer {
  readonly group: THREE.Group;
  setShake(intensity: number): void;
  setBank?(rollRad: number): void;
  setCelestialLighting?(state: CelestialLightState): void;
  update?(elapsedSeconds: number): void;
  setAlert(level: number): void;
  dispose(): void;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let v = Math.imul(s ^ (s >>> 15), s | 1);
    v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}

/** 烘焙轻量 256×128 深空星光反射贴图，为全部 PBR 金属与防热瓦提供真实环境高光。 */
function bakeSpaceEnvMap(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx !== null) {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#1d2c3d");
    grad.addColorStop(0.32, "#354a60");
    grad.addColorStop(0.48, "#0e151d");
    grad.addColorStop(0.75, "#070b10");
    grad.addColorStop(1, "#040609");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // 模拟主星高光反射带（在金属斜边上形成利落的电影冷白反光条）
    const sunSpot = ctx.createRadialGradient(w * 0.72, h * 0.26, 2, w * 0.72, h * 0.26, 46);
    sunSpot.addColorStop(0, "rgba(235, 246, 255, 0.92)");
    sunSpot.addColorStop(0.35, "rgba(150, 185, 218, 0.38)");
    sunSpot.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = sunSpot;
    ctx.fillRect(0, 0, w, h);

    // 左侧极柔和冷青补光反射
    const rimSpot = ctx.createRadialGradient(w * 0.22, h * 0.38, 2, w * 0.22, h * 0.38, 52);
    rimSpot.addColorStop(0, "rgba(110, 165, 198, 0.42)");
    rimSpot.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = rimSpot;
    ctx.fillRect(0, 0, w, h);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

interface AerospaceTexturePack {
  readonly envMap: THREE.CanvasTexture;
  readonly hullCeramicMap: THREE.CanvasTexture;
  readonly hullCeramicBump: THREE.CanvasTexture;
  readonly hullCeramicRough: THREE.CanvasTexture;
  readonly darkTileMap: THREE.CanvasTexture;
  readonly darkTileBump: THREE.CanvasTexture;
  readonly kaptonBump: THREE.CanvasTexture;
  readonly carbonDashBump: THREE.CanvasTexture;
}

/** 烘焙 512×512 写实航天防热瓦、风化陶瓷外甲、暗炭复合面板与皱褶 Kapton 隔热箔贴图。 */
function bakeAerospaceTextures(): AerospaceTexturePack {
  const size = 512;
  const rand = seededRand(20261215);

  const ceramicCanvas = document.createElement("canvas");
  ceramicCanvas.width = size;
  ceramicCanvas.height = size;
  const cCtx = ceramicCanvas.getContext("2d");

  const cBumpCanvas = document.createElement("canvas");
  cBumpCanvas.width = size;
  cBumpCanvas.height = size;
  const cbCtx = cBumpCanvas.getContext("2d");

  const cRoughCanvas = document.createElement("canvas");
  cRoughCanvas.width = size;
  cRoughCanvas.height = size;
  const crCtx = cRoughCanvas.getContext("2d");

  if (cCtx !== null && cbCtx !== null && crCtx !== null) {
    // 航天器外甲：带轻微烧蚀风化的冷灰白航空陶瓷涂装（《星际穿越》Ranger / NASA 航天飞机色调）
    cCtx.fillStyle = "#5c6670";
    cCtx.fillRect(0, 0, size, size);
    cbCtx.fillStyle = "#828282";
    cbCtx.fillRect(0, 0, size, size);
    crCtx.fillStyle = "#a8a8a8";
    crCtx.fillRect(0, 0, size, size);

    // 错缝陶瓷防热瓦分块与自然微色差
    const rows = 8;
    const cols = 4;
    const cellH = size / rows;
    const cellW = size / cols;
    for (let r = 0; r < rows; r += 1) {
      const offsetX = (r % 2) * (cellW * 0.5);
      for (let c = -1; c <= cols; c += 1) {
        const x = c * cellW + offsetX;
        const y = r * cellH;
        const delta = Math.round((rand() - 0.5) * 24);
        const base = 92 + delta;
        cCtx.fillStyle = `rgb(${base}, ${base + 7}, ${base + 14})`;
        cCtx.fillRect(x + 2, y + 2, cellW - 4, cellH - 4);

        const roughVal = Math.round(145 + rand() * 55);
        crCtx.fillStyle = `rgb(${roughVal}, ${roughVal}, ${roughVal})`;
        crCtx.fillRect(x + 2, y + 2, cellW - 4, cellH - 4);

        // 瓦片微深缝与高光倒角边
        cCtx.strokeStyle = "rgba(12, 15, 20, 0.85)";
        cCtx.lineWidth = 2.5;
        cCtx.strokeRect(x + 1, y + 1, cellW - 2, cellH - 2);
        cbCtx.strokeStyle = "#222222";
        cbCtx.lineWidth = 3.5;
        cbCtx.strokeRect(x + 1, y + 1, cellW - 2, cellH - 2);
      }
    }

    // 真实再入烧蚀烟痕与微划痕（打破“全新电脑建模”的塑料假感！）
    for (let i = 0; i < 65; i += 1) {
      const sx = rand() * size;
      const sy = rand() * size;
      const len = 35 + rand() * 110;
      const grad = cCtx.createLinearGradient(sx, sy, sx, sy + len);
      grad.addColorStop(0, `rgba(18, 22, 27, ${(0.08 + rand() * 0.16).toFixed(3)})`);
      grad.addColorStop(1, "rgba(18, 22, 27, 0)");
      cCtx.fillStyle = grad;
      cCtx.fillRect(sx - 6, sy, 8 + rand() * 14, len);
    }
    // 细微金属划痕（粗糙度降低，在逆光下泛出精细金属拉丝反光）
    for (let i = 0; i < 120; i += 1) {
      const x1 = rand() * size;
      const y1 = rand() * size;
      const x2 = x1 + (rand() - 0.5) * 32;
      const y2 = y1 + (rand() - 0.5) * 48;
      cCtx.strokeStyle = `rgba(185, 198, 210, ${(0.06 + rand() * 0.12).toFixed(3)})`;
      cCtx.lineWidth = 1;
      cCtx.beginPath();
      cCtx.moveTo(x1, y1);
      cCtx.lineTo(x2, y2);
      cCtx.stroke();

      crCtx.strokeStyle = "rgba(75, 75, 75, 0.55)";
      crCtx.beginPath();
      crCtx.moveTo(x1, y1);
      crCtx.lineTo(x2, y2);
      crCtx.stroke();
    }

    // 克制精准的航空工程涂装标识：检修口边框、黄黑警示斜纹与编号
    cCtx.strokeStyle = "rgba(210, 222, 232, 0.36)";
    cCtx.lineWidth = 2;
    cCtx.strokeRect(24, 140, 148, 84);
    cCtx.fillStyle = "rgba(218, 160, 62, 0.62)";
    for (let k = 0; k < 5; k += 1) {
      cCtx.fillRect(32 + k * 14, 148, 7, 10);
    }
    cCtx.fillStyle = "rgba(215, 225, 234, 0.48)";
    cCtx.font = "bold 14px monospace";
    cCtx.fillText("ARC-01 // RCS BAY", 32, 182);
    cCtx.font = "11px monospace";
    cCtx.fillText("NO STEP · THERMAL SHIELD", 32, 204);

    // 沉头螺钉矩阵
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const bx = c * cellW + 10;
        const by = r * cellH + 10;
        cCtx.fillStyle = "#171c22";
        cCtx.beginPath();
        cCtx.arc(bx, by, 2.2, 0, Math.PI * 2);
        cCtx.fill();
        cbCtx.fillStyle = "#353535";
        cbCtx.beginPath();
        cbCtx.arc(bx, by, 2.4, 0, Math.PI * 2);
        cbCtx.fill();
      }
    }
  }

  // 暗炭耐热复合装甲贴图（用于飞船底甲、A 柱与操作台骨架）
  const darkCanvas = document.createElement("canvas");
  darkCanvas.width = 256;
  darkCanvas.height = 256;
  const dCtx = darkCanvas.getContext("2d");

  const darkBumpCanvas = document.createElement("canvas");
  darkBumpCanvas.width = 256;
  darkBumpCanvas.height = 256;
  const dbCtx = darkBumpCanvas.getContext("2d");

  if (dCtx !== null && dbCtx !== null) {
    dCtx.fillStyle = "#202730";
    dCtx.fillRect(0, 0, 256, 256);
    dbCtx.fillStyle = "#808080";
    dbCtx.fillRect(0, 0, 256, 256);

    for (let y = 0; y < 256; y += 2) {
      const shade = Math.round(28 + rand() * 11);
      dCtx.fillStyle = `rgb(${shade}, ${shade + 5}, ${shade + 11})`;
      dCtx.fillRect(0, y, 256, 1);
      const b = Math.round(122 + rand() * 14);
      dbCtx.fillStyle = `rgb(${b}, ${b}, ${b})`;
      dbCtx.fillRect(0, y, 256, 1);
    }

    // 精密装甲拼缝与暗铆钉
    dCtx.strokeStyle = "rgba(7, 10, 14, 0.9)";
    dCtx.lineWidth = 2.5;
    dCtx.strokeRect(2, 2, 252, 252);
    dCtx.beginPath();
    dCtx.moveTo(0, 128);
    dCtx.lineTo(256, 128);
    dCtx.moveTo(128, 0);
    dCtx.lineTo(128, 256);
    dCtx.stroke();

    dbCtx.strokeStyle = "#202020";
    dbCtx.lineWidth = 3;
    dbCtx.strokeRect(2, 2, 252, 252);
    dbCtx.beginPath();
    dbCtx.moveTo(0, 128);
    dbCtx.lineTo(256, 128);
    dbCtx.moveTo(128, 0);
    dbCtx.lineTo(128, 256);
    dbCtx.stroke();
  }

  // 皱褶金色 Kapton 航天隔热箔凹凸贴图
  const kaptonCanvas = document.createElement("canvas");
  kaptonCanvas.width = 128;
  kaptonCanvas.height = 128;
  const kCtx = kaptonCanvas.getContext("2d");
  if (kCtx !== null) {
    kCtx.fillStyle = "#808080";
    kCtx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 90; i += 1) {
      const cx = rand() * 128;
      const cy = rand() * 128;
      const rad = 8 + rand() * 20;
      const val = Math.round(60 + rand() * 140);
      kCtx.fillStyle = `rgba(${val}, ${val}, ${val}, 0.45)`;
      kCtx.beginPath();
      kCtx.moveTo(cx, cy - rad);
      kCtx.lineTo(cx + rad * 0.9, cy + rad * 0.4);
      kCtx.lineTo(cx - rad * 0.8, cy + rad * 0.7);
      kCtx.closePath();
      kCtx.fill();
    }
  }

  // 仪表台防眩光碳纤微纹贴图
  const carbonCanvas = document.createElement("canvas");
  carbonCanvas.width = 64;
  carbonCanvas.height = 64;
  const cbDash = carbonCanvas.getContext("2d");
  if (cbDash !== null) {
    cbDash.fillStyle = "#767676";
    cbDash.fillRect(0, 0, 64, 64);
    for (let y = 0; y < 64; y += 4) {
      for (let x = 0; x < 64; x += 4) {
        const bright = ((x + y) / 4) % 2 === 0 ? "#969696" : "#626262";
        cbDash.fillStyle = bright;
        cbDash.fillRect(x, y, 2, 2);
      }
    }
  }

  const wrap = (canvas: HTMLCanvasElement, rx: number, ry: number, srgb: boolean): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(rx, ry);
    return tex;
  };

  return {
    envMap: bakeSpaceEnvMap(),
    hullCeramicMap: wrap(ceramicCanvas, 1, 2, true),
    hullCeramicBump: wrap(cBumpCanvas, 1, 2, false),
    hullCeramicRough: wrap(cRoughCanvas, 1, 2, false),
    darkTileMap: wrap(darkCanvas, 2, 2, true),
    darkTileBump: wrap(darkBumpCanvas, 2, 2, false),
    kaptonBump: wrap(kaptonCanvas, 3, 6, false),
    carbonDashBump: wrap(carbonCanvas, 10, 4, false),
  };
}

/** 烘焙高精细 512×256 嵌入式航电 MFD 显控屏纹理（带防眩光玻璃暗角、人工地平仪、推进曲线与物理按键指示）。 */
function bakeMfdTexture(side: "left" | "right"): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx !== null) {
    // 沉稳低饱和 OLED 航电黑底（绝不刺眼过曝）
    ctx.fillStyle = "#060b10";
    ctx.fillRect(0, 0, w, h);

    // 极细微 CRT/OLED 扫描线与坐标格
    ctx.strokeStyle = "rgba(86, 178, 186, 0.11)";
    ctx.lineWidth = 1;
    for (let x = 24; x < w - 16; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 34);
      ctx.lineTo(x, h - 28);
      ctx.stroke();
    }
    for (let y = 44; y < h - 24; y += 26) {
      ctx.beginPath();
      ctx.moveTo(16, y);
      ctx.lineTo(w - 16, y);
      ctx.stroke();
    }

    // 顶栏状态条与底部物理软键标签
    ctx.fillStyle = "rgba(24, 42, 54, 0.72)";
    ctx.fillRect(10, 10, w - 20, 22);
    ctx.strokeStyle = "rgba(116, 178, 192, 0.45)";
    ctx.lineWidth = 1.2;
    ctx.strokeRect(10, 10, w - 20, h - 20);

    ctx.font = "bold 13px monospace";
    if (side === "left") {
      ctx.fillStyle = "#76cfd0";
      ctx.fillText("NAV-01 // ORBITAL ATTITUDE", 20, 26);
      ctx.fillStyle = "#d99e44";
      ctx.fillText("GYRO LOCK", w - 98, 26);

      // 左侧精密姿态球罗盘与俯仰刻度
      const cx = 132;
      const cy = 136;
      ctx.strokeStyle = "rgba(118, 207, 208, 0.72)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, 68, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "rgba(118, 207, 208, 0.38)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, 38, 0, Math.PI * 2);
      ctx.stroke();

      // 360° 刻度齿
      for (let deg = 0; deg < 360; deg += 15) {
        const rad = (deg * Math.PI) / 180;
        const rIn = deg % 45 === 0 ? 58 : 63;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(rad) * rIn, cy + Math.sin(rad) * rIn);
        ctx.lineTo(cx + Math.cos(rad) * 68, cy + Math.sin(rad) * 68);
        ctx.stroke();
      }

      // 人工地平线与向量十字
      ctx.strokeStyle = "#88dce0";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - 46, cy + 4);
      ctx.lineTo(cx - 12, cy + 4);
      ctx.moveTo(cx + 12, cy + 4);
      ctx.lineTo(cx + 46, cy + 4);
      ctx.moveTo(cx, cy - 30);
      ctx.lineTo(cx, cy + 30);
      ctx.stroke();

      // 轨道目标方位亮点
      ctx.fillStyle = "#e3a645";
      ctx.beginPath();
      ctx.arc(cx + 28, cy - 22, 4.5, 0, Math.PI * 2);
      ctx.fill();

      // 右侧精密三轴遥测条 + 数值读数
      const labels = ["PITCH", "YAW  ", "ROLL ", "RCS-P", "THRM "];
      const vals = [0.62, 0.48, 0.51, 0.84, 0.36];
      const readouts = ["+0.4°", "-0.2°", " 0.0°", "98 bar", "291 K"];
      ctx.font = "12px monospace";
      for (let i = 0; i < 5; i += 1) {
        const y = 66 + i * 28;
        ctx.fillStyle = "#7b93a4";
        ctx.fillText(labels[i] ?? "", 232, y + 10);
        ctx.fillStyle = "rgba(72, 92, 108, 0.35)";
        ctx.fillRect(284, y, 140, 11);
        ctx.fillStyle = i === 3 ? "#d99e44" : "#55b8bc";
        ctx.fillRect(284, y, Math.round(140 * (vals[i] ?? 0.5)), 11);
        ctx.fillStyle = "#b8cad6";
        ctx.fillText(readouts[i] ?? "", 434, y + 10);
      }

      // 底部软键标识
      ctx.fillStyle = "#627a8b";
      ctx.font = "11px monospace";
      ctx.fillText("[F1] ORB   [F2] ATT   [F3] STAR   [F4] RCS   [F5] LOG", 26, h - 18);
    } else {
      ctx.fillStyle = "#76cfd0";
      ctx.fillText("PROP-02 // MAIN ENGINE & RCS", 20, 26);
      ctx.fillStyle = "#56b89e";
      ctx.fillText("BUS NOMINAL", w - 112, 26);

      // 上半区：双通道热力学/推进示波曲线
      ctx.strokeStyle = "#74cdd6";
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x = 24; x < w - 24; x += 4) {
        const t = (x - 24) / (w - 48);
        const y = 96 + Math.sin(t * 20) * 20 * Math.sin(t * Math.PI) + Math.cos(t * 8) * 7;
        if (x === 24) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      ctx.strokeStyle = "rgba(227, 166, 69, 0.72)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let x = 24; x < w - 24; x += 5) {
        const t = (x - 24) / (w - 48);
        const y = 112 + Math.cos(t * 14 + 0.8) * 12 * Math.sin(t * Math.PI);
        if (x === 24) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // 下半区：四联装姿态喷口状态块 + 核电母线状态
      const quads = ["RCS-A OK", "RCS-B OK", "HULL 100%", "CRYO STBY"];
      ctx.font = "12px monospace";
      for (let i = 0; i < 4; i += 1) {
        const bx = 24 + i * 118;
        ctx.fillStyle = i === 3 ? "rgba(217, 158, 68, 0.16)" : "rgba(85, 184, 188, 0.14)";
        ctx.fillRect(bx, 164, 108, 38);
        ctx.strokeStyle = i === 3 ? "rgba(217, 158, 68, 0.65)" : "rgba(85, 184, 188, 0.55)";
        ctx.strokeRect(bx, 164, 108, 38);
        ctx.fillStyle = i === 3 ? "#e3a645" : "#80d6d8";
        ctx.fillText(quads[i] ?? "", bx + 12, 188);
      }

      ctx.fillStyle = "#627a8b";
      ctx.font = "11px monospace";
      ctx.fillText("[F1] FUEL  [F2] THRM  [F3] PWR    [F4] VALV  [F5] TEST", 26, h - 18);
    }

    // 防眩光玻璃边缘暗角
    const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.28, w * 0.5, h * 0.5, w * 0.62);
    vig.addColorStop(0, "rgba(0, 0, 0, 0)");
    vig.addColorStop(1, "rgba(0, 0, 0, 0.42)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 烘焙高清 512×96 顶棚航空断路器与拨动开关阵列（《异形》Nostromo + NASA 顶棚面板）。 */
function bakeOverheadSwitchTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 96;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx !== null) {
    ctx.fillStyle = "#0b1016";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(130, 156, 176, 0.32)";
    ctx.lineWidth = 2;
    ctx.strokeRect(4, 4, w - 8, h - 8);

    // 顶部细微母线标签
    ctx.fillStyle = "rgba(155, 178, 196, 0.52)";
    ctx.font = "bold 11px monospace";
    ctx.fillText("BUS-A    RCS    CRYO    AVIONICS    NAV-LGT    AUX", 22, 22);

    // 14 组实体机械拨动开关 + 防误触金属护栏 + 低饱和航空状态灯
    for (let i = 0; i < 14; i += 1) {
      const x = 20 + i * 34;
      const isAmber = i === 3 || i === 8 || i === 11;
      const isOff = i === 5 || i === 12;
      // 开关凹槽底
      ctx.fillStyle = "#161e27";
      ctx.fillRect(x, 32, 22, 48);
      ctx.strokeStyle = "rgba(115, 138, 156, 0.35)";
      ctx.lineWidth = 1;
      ctx.strokeRect(x, 32, 22, 48);
      // 顶部状态指示微灯
      ctx.fillStyle = isOff
        ? "rgba(80, 96, 110, 0.35)"
        : isAmber
          ? "rgba(232, 166, 68, 0.85)"
          : "rgba(92, 196, 188, 0.78)";
      ctx.fillRect(x + 4, 37, 14, 7);
      // 金属拨杆柱
      ctx.fillStyle = "#7e8e9d";
      ctx.fillRect(x + 8, 50, 6, 22);
      ctx.fillStyle = "#b5c4d1";
      ctx.fillRect(x + 7, isOff ? 64 : 49, 8, 6);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 烘焙仪表台前缘微型告警指示条（低饱和航空状态指示灯块）。 */
function bakeAnnunciatorTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 32;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx !== null) {
    ctx.fillStyle = "#090d12";
    ctx.fillRect(0, 0, w, h);
    const items: readonly [string, string][] = [
      ["SYS OK", "#4faea6"],
      ["RCS ARM", "#4faea6"],
      ["GYRO", "#4faea6"],
      ["CRYO", "#d4983e"],
      ["HULL", "#4faea6"],
    ];
    ctx.font = "bold 9px monospace";
    for (let i = 0; i < items.length; i += 1) {
      const x = 6 + i * 50;
      const [label, color] = items[i] ?? ["", "#4faea6"];
      ctx.fillStyle = "rgba(18, 26, 34, 0.9)";
      ctx.fillRect(x, 5, 44, 22);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.strokeRect(x, 5, 44, 22);
      ctx.fillStyle = color;
      ctx.fillText(label, x + 5, 19);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCockpit(): CockpitLayer {
  const group = new THREE.Group();
  const geometries: { dispose(): void }[] = [];
  const materials: { dispose(): void }[] = [];
  const textures: { dispose(): void }[] = [];

  // =========================================================================
  // 1. 电影级自然三点光 + 实时天体环境光联动 + 真实太空自阴影
  // =========================================================================
  const starKeyLight = new THREE.DirectionalLight(0xeef5ff, 2.55);
  starKeyLight.position.set(5.5, 6.8, 2.8);
  starKeyLight.castShadow = true;
  starKeyLight.shadow.mapSize.width = 512;
  starKeyLight.shadow.mapSize.height = 512;
  starKeyLight.shadow.camera.left = -3.4;
  starKeyLight.shadow.camera.right = 3.4;
  starKeyLight.shadow.camera.top = 2.6;
  starKeyLight.shadow.camera.bottom = -2.6;
  starKeyLight.shadow.camera.near = 0.5;
  starKeyLight.shadow.camera.far = 16;
  starKeyLight.shadow.bias = -0.0008;
  starKeyLight.shadow.normalBias = 0.015;

  // 窗外天体实时反照主光（从前方 -Z 倒打向舰艏外甲与 A 柱倒角：黑洞呈炽烈暖金、巨行星呈冷蓝扫光）
  const celestialLight = new THREE.DirectionalLight(0x9ec4e8, 0.75);
  celestialLight.position.set(0.4, 1.4, -7.5);

  const rimFillLight = new THREE.DirectionalLight(0x6b8fb2, 0.85);
  rimFillLight.position.set(-7, 2.0, 2.0);

  const ambientBounce = new THREE.HemisphereLight(0x647d96, 0x10161e, 0.92);

  // 克制极轻柔的舱内微光，绝不在仪表台边缘产生过曝白斑
  const dashFillLeft = new THREE.PointLight(0x529fa3, 0.14, 1.1, 2.0);
  dashFillLeft.position.set(-0.68, -0.34, -0.94);
  const dashFillRight = new THREE.PointLight(0x529fa3, 0.14, 1.1, 2.0);
  dashFillRight.position.set(0.68, -0.34, -0.94);

  // 飞行段推进加速时亮起的冷青喷口反光
  const boostHullLight = new THREE.PointLight(0x68e4ff, 0, 3.2, 1.6);
  boostHullLight.position.set(0, -0.52, -2.55);

  group.add(
    starKeyLight,
    celestialLight,
    rimFillLight,
    ambientBounce,
    dashFillLeft,
    dashFillRight,
    boostHullLight,
  );

  const pack = bakeAerospaceTextures();
  const mfdLeftTex = bakeMfdTexture("left");
  const mfdRightTex = bakeMfdTexture("right");
  const overheadTex = bakeOverheadSwitchTexture();
  const annunciatorTex = bakeAnnunciatorTexture();
  textures.push(
    pack.envMap,
    pack.hullCeramicMap,
    pack.hullCeramicBump,
    pack.hullCeramicRough,
    pack.darkTileMap,
    pack.darkTileBump,
    pack.kaptonBump,
    pack.carbonDashBump,
    mfdLeftTex,
    mfdRightTex,
    overheadTex,
    annunciatorTex,
  );

  // =========================================================================
  // 2. 带真实 envMap 金属反射的写实航天 PBR 材质家族
  // =========================================================================
  const cockpitFrameMat = new THREE.MeshStandardMaterial({
    color: 0x1d252f,
    roughness: 0.62,
    metalness: 0.36,
    map: pack.darkTileMap,
    bumpMap: pack.darkTileBump,
    bumpScale: 0.015,
    envMap: pack.envMap,
    envMapIntensity: 0.78,
  });

  // 舱内深暗哑光侧壁，防止前方强天体反照光把左右外缘洗亮发平
  const cockpitWallMat = new THREE.MeshStandardMaterial({
    color: 0x0f141b,
    roughness: 0.84,
    metalness: 0.14,
    map: pack.darkTileMap,
    bumpMap: pack.darkTileBump,
    bumpScale: 0.012,
    envMap: pack.envMap,
    envMapIntensity: 0.35,
  });

  const cockpitBevelMat = new THREE.MeshStandardMaterial({
    color: 0x3b4652,
    roughness: 0.40,
    metalness: 0.62,
    envMap: pack.envMap,
    envMapIntensity: 1.15,
  });

  const carbonDashMat = new THREE.MeshStandardMaterial({
    color: 0x1a2028,
    roughness: 0.68,
    metalness: 0.22,
    bumpMap: pack.carbonDashBump,
    bumpScale: 0.008,
    envMap: pack.envMap,
    envMapIntensity: 0.65,
  });

  const rubberSealMat = new THREE.MeshStandardMaterial({
    color: 0x0e1217,
    roughness: 0.88,
    metalness: 0.05,
  });

  const hullCeramicMat = new THREE.MeshStandardMaterial({
    color: 0x86929e,
    roughness: 0.62,
    metalness: 0.34,
    map: pack.hullCeramicMap,
    bumpMap: pack.hullCeramicBump,
    bumpScale: 0.026,
    roughnessMap: pack.hullCeramicRough,
    envMap: pack.envMap,
    envMapIntensity: 1.05,
  });

  const hullDarkThermalMat = new THREE.MeshStandardMaterial({
    color: 0x333c46,
    roughness: 0.66,
    metalness: 0.38,
    map: pack.darkTileMap,
    bumpMap: pack.darkTileBump,
    bumpScale: 0.022,
    envMap: pack.envMap,
    envMapIntensity: 0.95,
  });

  const titaniumPipeMat = new THREE.MeshStandardMaterial({
    color: 0x707e8c,
    roughness: 0.32,
    metalness: 0.78,
    envMap: pack.envMap,
    envMapIntensity: 1.35,
  });

  // NASA / 星际穿越标志性皱褶金色 Kapton 隔热箔材质（藏在凹槽设备舱内，写实度飙升！）
  const kaptonGoldMat = new THREE.MeshStandardMaterial({
    color: 0xb88b3c,
    roughness: 0.34,
    metalness: 0.82,
    bumpMap: pack.kaptonBump,
    bumpScale: 0.035,
    envMap: pack.envMap,
    envMapIntensity: 1.45,
  });

  const mfdLeftMat = new THREE.MeshStandardMaterial({
    color: 0x05090e,
    emissive: 0xffffff,
    emissiveMap: mfdLeftTex,
    emissiveIntensity: 0.92,
    roughness: 0.14,
    metalness: 0.08,
    envMap: pack.envMap,
    envMapIntensity: 0.35,
  });

  const mfdRightMat = new THREE.MeshStandardMaterial({
    color: 0x05090e,
    emissive: 0xffffff,
    emissiveMap: mfdRightTex,
    emissiveIntensity: 0.92,
    roughness: 0.14,
    metalness: 0.08,
    envMap: pack.envMap,
    envMapIntensity: 0.35,
  });

  const overheadLightMat = new THREE.MeshStandardMaterial({
    color: 0x090e14,
    emissive: 0xffffff,
    emissiveMap: overheadTex,
    emissiveIntensity: 0.88,
    roughness: 0.28,
    metalness: 0.16,
  });

  const annunciatorMat = new THREE.MeshStandardMaterial({
    color: 0x090d12,
    emissive: 0xffffff,
    emissiveMap: annunciatorTex,
    emissiveIntensity: 0.95,
    roughness: 0.22,
    metalness: 0.12,
  });

  const strobeCyanMat = new THREE.MeshBasicMaterial({ color: 0x7ae8f0 });
  const strobeAmberMat = new THREE.MeshBasicMaterial({ color: 0xf0a642 });
  const lensRubyMat = new THREE.MeshBasicMaterial({ color: 0xd95b48 });
  const boostPlumeMat = new THREE.MeshBasicMaterial({
    color: 0x74ecff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  materials.push(
    cockpitFrameMat,
    cockpitWallMat,
    cockpitBevelMat,
    carbonDashMat,
    rubberSealMat,
    hullCeramicMat,
    hullDarkThermalMat,
    titaniumPipeMat,
    kaptonGoldMat,
    mfdLeftMat,
    mfdRightMat,
    overheadLightMat,
    annunciatorMat,
    strobeCyanMat,
    strobeAmberMat,
    lensRubyMat,
    boostPlumeMat,
  );

  const addBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial,
    rx = 0,
    ry = 0,
    rz = 0,
    shadow = false,
  ): THREE.Mesh => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = shadow;
    mesh.receiveShadow = shadow;
    group.add(mesh);
    geometries.push(geo);
    return mesh;
  };

  /** 真实斜切倒角航天装甲板（ExtrudeGeometry 2 段倒角，彻底打破 90° 直角方盒塑料感）。 */
  const addBeveledPanel = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial,
    rx = 0,
    ry = 0,
    rz = 0,
    bevel = 0.022,
  ): THREE.Mesh => {
    const bw = Math.max(0.02, w - bevel * 2);
    const bh = Math.max(0.02, h - bevel * 2);
    const hw = bw * 0.5;
    const hh = bh * 0.5;
    const c = Math.min(hw, hh) * 0.24;
    const shape = new THREE.Shape();
    shape.moveTo(-hw + c, -hh);
    shape.lineTo(hw - c, -hh);
    shape.lineTo(hw, -hh + c);
    shape.lineTo(hw, hh - c);
    shape.lineTo(hw - c, hh);
    shape.lineTo(-hw + c, hh);
    shape.lineTo(-hw, hh - c);
    shape.lineTo(-hw, -hh + c);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(0.02, d - bevel * 2),
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 2,
      steps: 1,
    });
    geo.center();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    geometries.push(geo);
    return mesh;
  };

  const addCylinder = (
    rt: number,
    rb: number,
    h: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial,
    rx = 0,
    ry = 0,
    rz = 0,
    segs = 14,
    shadow = false,
  ): THREE.Mesh => {
    const geo = new THREE.CylinderGeometry(rt, rb, h, segs, 1);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = shadow;
    mesh.receiveShadow = shadow;
    group.add(mesh);
    geometries.push(geo);
    return mesh;
  };

  // =========================================================================
  // A. 实心重工驾驶舱围合骨架（暗阳极氧化铝 + 橡胶玻璃密封条 + 金属抓手，绝无荧光塑料边！）
  // =========================================================================
  // 左右厚重多面削切 A 柱 + 黑色橡胶密封胶条 + 内侧微倒角金属筋
  for (const side of [-1, 1] as const) {
    // 实心外侧装甲舱壁（深暗哑光，把高光焦点留给金属 A 柱倒角与窗外舰艏！）
    addBox(1.85, 2.8, 1.25, side * 2.16, 0.0, -1.28, cockpitWallMat, 0, -side * 0.24, 0);
    // 主 A 柱承力斜梁
    addBox(0.24, 2.25, 0.30, side * 1.24, 0.02, -1.32, cockpitFrameMat, 0, -side * 0.24, -side * 0.14);
    // 黑色厚橡胶玻璃密封胶条（内缘细节，真实航空舷窗特征）
    addBox(0.032, 1.80, 0.06, side * 1.11, 0.03, -1.25, rubberSealMat, 0, -side * 0.24, -side * 0.14);
    // 暗枪灰金属倒角边与舱内管状抓手
    addBox(0.042, 1.72, 0.08, side * 1.15, 0.03, -1.22, cockpitBevelMat, 0, -side * 0.24, -side * 0.14);
    addCylinder(0.011, 0.011, 0.34, side * 1.07, 0.18, -1.16, titaniumPipeMat, 0, 0, -side * 0.14, 10);
  }

  // 顶部实心舱顶 + 梯形上檐 + 深嵌高清 Nostromo 断路器开关面板
  addBox(4.8, 1.15, 1.4, 0, 1.24, -1.30, cockpitFrameMat, 0.14, 0, 0);
  addBox(1.38, 0.13, 0.24, -0.66, 0.65, -1.28, cockpitFrameMat, 0.22, 0, -0.10);
  addBox(1.38, 0.13, 0.24, 0.66, 0.65, -1.28, cockpitFrameMat, 0.22, 0, 0.10);
  addBox(0.92, 0.13, 0.22, 0, 0.65, -1.26, cockpitFrameMat, 0.24, 0, 0);
  addBox(0.76, 0.018, 0.03, 0, 0.578, -1.13, rubberSealMat, 0.24, 0, 0);
  // 顶棚断路器背光面板 + 两侧金属防撞护杆
  addBox(0.68, 0.082, 0.022, 0, 0.618, -1.11, overheadLightMat, 0.38, 0, 0);
  addCylinder(0.008, 0.008, 0.72, 0, 0.575, -1.09, titaniumPipeMat, 0, 0, Math.PI / 2, 10);

  // =========================================================================
  // B. 精工润色操作台（碳纤防眩光台面 + 深嵌高清 MFD 遮光罩 + 物理旋钮/告警灯/双油门杆）
  // =========================================================================
  // 底部完全封闭不透光的实心操作台主甲板
  addBox(4.8, 1.15, 1.4, 0, -1.06, -1.22, carbonDashMat, -0.16, 0, 0);
  // 中央低矮遮光台面（为下方叙事区让路）+ 橡胶前缘
  addBox(2.2, 0.075, 0.42, 0, -0.54, -1.30, carbonDashMat, -0.06, 0, 0);
  addBox(2.1, 0.016, 0.03, 0, -0.502, -1.11, rubberSealMat, -0.06, 0, 0);

  // 左右精工仪表翼罩 + 清晰直视的高清 MFD 显示屏 + 物理旋钮与告警指示条
  for (const side of [-1, 1] as const) {
    const mfdMat = side === -1 ? mfdLeftMat : mfdRightMat;
    // 顶部微退防眩光遮光罩（既立体包裹屏幕又不遮挡正面 512×256 航电画面）
    addBox(0.84, 0.055, 0.28, side * 0.78, -0.372, -1.24, carbonDashMat, -0.04, -side * 0.18, -side * 0.03);
    addBox(0.82, 0.012, 0.025, side * 0.77, -0.346, -1.105, cockpitBevelMat, -0.04, -side * 0.18, -side * 0.03);
    // 深色金属内框壳体（略抬高、微倾朝向驾驶员视线，完整露出姿态罗盘与推进波形！）
    addBox(0.45, 0.23, 0.055, side * 0.75, -0.495, -1.075, cockpitFrameMat, -0.10, -side * 0.22, -side * 0.02);
    // MFD 液晶玻璃本体
    addBox(0.41, 0.195, 0.02, side * 0.745, -0.493, -1.046, mfdMat, -0.10, -side * 0.22, -side * 0.02);
    // 屏下方微型物理旋钮与按键排
    for (let k = 0; k < 4; k += 1) {
      const kx = side * (0.58 + k * 0.095);
      addCylinder(0.011, 0.013, 0.024, kx, -0.605, -1.02, titaniumPipeMat, Math.PI / 2 - 0.12, 0, 0, 10);
    }
    // 屏上方微型航空告警指示灯条（SYS OK / RCS ARM / CRYO）
    addBox(0.32, 0.034, 0.016, side * 0.745, -0.376, -1.065, annunciatorMat, -0.06, -side * 0.22, -side * 0.02);
  }

  // 左侧精工双联油门推进杆总成（金属双臂 + 哑光握把，压低不挡字幕）
  addBox(0.11, 0.038, 0.14, -0.49, -0.56, -1.06, cockpitFrameMat, -0.12, 0.14, 0);
  addCylinder(0.008, 0.010, 0.11, -0.51, -0.505, -1.05, titaniumPipeMat, 0.26, 0, 0, 10);
  addCylinder(0.008, 0.010, 0.11, -0.47, -0.505, -1.05, titaniumPipeMat, 0.26, 0, 0, 10);
  addBox(0.095, 0.028, 0.038, -0.49, -0.455, -1.025, rubberSealMat, 0.14, 0.14, 0);

  // =========================================================================
  // C. 窗外写实多层舰艏外设（真实倒角削切防热瓦 + 实时自阴影 + 凹槽 Kapton 隔热箔 + RCS 喷焰）
  // =========================================================================
  const strobes: THREE.Mesh[] = [];
  const boostPlumes: THREE.Mesh[] = [];

  for (const side of [-1, 1] as const) {
    // 1. 底层暗炭色重型倒角防热主船体（带内收楔形角度与真实自阴影）
    addBeveledPanel(0.96, 0.24, 3.15, side * 1.42, -0.82, -3.05, hullDarkThermalMat, 0.05, -side * 0.15, side * 0.08, 0.026);
    // 2. 外侧斜面削切倒角防热裙板
    addBeveledPanel(0.32, 0.19, 2.85, side * 1.92, -0.86, -3.12, hullDarkThermalMat, 0.05, -side * 0.18, side * 0.42, 0.02);
    // 3. 上层分段式倒角风化航空陶瓷防热整流罩（前/后两段留出中间凹槽设备舱）
    addBeveledPanel(0.62, 0.11, 1.15, side * 1.44, -0.65, -2.25, hullCeramicMat, 0.05, -side * 0.15, side * 0.08, 0.018);
    addBeveledPanel(0.56, 0.10, 1.10, side * 1.24, -0.60, -3.88, hullCeramicMat, 0.05, -side * 0.15, side * 0.08, 0.018);
    // 舰艏前端斜切耐烧蚀尖鼻锥（消除生硬平头断面）
    addBeveledPanel(0.46, 0.12, 0.55, side * 1.14, -0.66, -4.55, hullDarkThermalMat, 0.24, -side * 0.15, side * 0.08, 0.016);

    // 4. 中段凹槽机械舱：皱褶金色 Kapton 隔热箔 + 钛合金双冷却管路 + 散热百叶栅格（全部投射真实太空阴影）
    addBox(0.42, 0.06, 0.78, side * 1.35, -0.66, -3.10, kaptonGoldMat, 0.05, -side * 0.15, side * 0.08, true);
    // 沿舱侧敷设的双股细金属液压/冷却管路
    addCylinder(0.016, 0.016, 2.35, side * 1.07, -0.61, -3.05, titaniumPipeMat, Math.PI / 2 + 0.05, 0, side * 0.15, 10, true);
    addCylinder(0.012, 0.012, 2.25, side * 1.12, -0.59, -3.05, titaniumPipeMat, Math.PI / 2 + 0.05, 0, side * 0.15, 10, true);
    // 横跨隔热舱的 4 根散热百叶筋条
    for (let r = 0; r < 4; r += 1) {
      addBox(0.44, 0.018, 0.036, side * (1.38 - r * 0.025), -0.605, -2.82 - r * 0.18, cockpitBevelMat, 0.05, -side * 0.15, side * 0.08, true);
    }

    // 5. 四联装写实 RCS 姿控推力器舱（带暗腔锥形金属喷口钟 + 加速时冷青喷焰）
    addBeveledPanel(0.24, 0.15, 0.34, side * 1.04, -0.63, -2.42, hullDarkThermalMat, 0.05, -side * 0.12, side * 0.06, 0.014);
    addCylinder(0.036, 0.058, 0.13, side * 0.99, -0.61, -2.59, titaniumPipeMat, Math.PI / 2, 0, 0, 12, true);
    addCylinder(0.026, 0.026, 0.02, side * 0.99, -0.61, -2.65, rubberSealMat, Math.PI / 2, 0, 0, 12);
    addCylinder(0.030, 0.048, 0.11, side * 1.06, -0.54, -2.42, titaniumPipeMat, 0, 0, 0, 12, true);
    const plume = addCylinder(0.005, 0.036, 0.42, side * 0.99, -0.61, -2.86, boostPlumeMat, Math.PI / 2, 0, 0, 10);
    boostPlumes.push(plume);

    // 6. 纤细写实多节式光学/激光雷达探杆（投射细长硬朗太空阴影）
    addCylinder(0.048, 0.060, 0.24, side * 1.66, -0.56, -2.75, hullDarkThermalMat, Math.PI / 2, 0, 0, 12, true);
    addCylinder(0.022, 0.034, 1.35, side * 1.66, -0.55, -3.50, titaniumPipeMat, Math.PI / 2, 0, 0, 12, true);
    addCylinder(0.036, 0.036, 0.06, side * 1.66, -0.55, -3.15, cockpitBevelMat, Math.PI / 2, 0, 0, 12, true);
    addCylinder(0.028, 0.028, 0.05, side * 1.66, -0.55, -3.72, cockpitBevelMat, Math.PI / 2, 0, 0, 12, true);
    // 光学传感器护罩与极细红宝石激光测距镜点
    addBeveledPanel(0.075, 0.068, 0.12, side * 1.66, -0.54, -4.18, hullDarkThermalMat, 0, 0, 0, 0.01);
    addBox(0.022, 0.022, 0.015, side * 1.66, -0.54, -4.245, lensRubyMat);
    // 发丝级前伸通讯鞭状天线
    addCylinder(0.004, 0.008, 0.72, side * 1.66, -0.52, -4.55, titaniumPipeMat, Math.PI / 2, 0, 0, 8);

    // 7. 精致航空翼尖频闪微灯（小巧锐利，左舷冷青 / 右舷琥珀）
    const strobe = addBox(
      0.032,
      0.022,
      0.042,
      side * 1.66,
      -0.495,
      -4.18,
      side === -1 ? strobeCyanMat : strobeAmberMat,
    );
    strobes.push(strobe);
  }

  // 中央玻璃极淡光学准星（不抢窗外星海与天体）
  const reticleGeometry = new THREE.BufferGeometry();
  reticleGeometry.setAttribute(
    "position",
    new THREE.BufferAttribute(
      new Float32Array([
        -0.065, 0, -1.05, -0.022, 0, -1.05,
        0.022, 0, -1.05, 0.065, 0, -1.05,
        0, -0.065, -1.05, 0, -0.022, -1.05,
        0, 0.022, -1.05, 0, 0.065, -1.05,
      ]),
      3,
    ),
  );
  const reticleMaterial = new THREE.LineBasicMaterial({
    color: 0x9cb8c9,
    transparent: true,
    opacity: 0.20,
  });
  group.add(new THREE.LineSegments(reticleGeometry, reticleMaterial));
  geometries.push(reticleGeometry);
  materials.push(reticleMaterial);

  // 撞击警示边框（减弱动效时亮起）
  const alertGeometry = new THREE.BufferGeometry();
  alertGeometry.setAttribute(
    "position",
    new THREE.BufferAttribute(
      new Float32Array([
        -1.02, 0.56, -1.02, 1.02, 0.56, -1.02,
        1.02, 0.56, -1.02, 1.02, -0.42, -1.02,
        1.02, -0.42, -1.02, -1.02, -0.42, -1.02,
        -1.02, -0.42, -1.02, -1.02, 0.56, -1.02,
      ]),
      3,
    ),
  );
  const alertMaterial = new THREE.LineBasicMaterial({
    color: 0x9cb8c9,
    transparent: true,
    opacity: 0,
  });
  group.add(new THREE.LineSegments(alertGeometry, alertMaterial));
  geometries.push(alertGeometry);
  materials.push(alertMaterial);

  const portStrobe = strobes[0];
  const starboardStrobe = strobes[1];
  let bankCurrent = 0;

  // 动态天体反照光平滑过渡目标状态
  const targetLightColor = new THREE.Color(0x9ec4e8);
  const currentLightColor = new THREE.Color(0x9ec4e8);
  let targetLightIntensity = 0.75;
  let targetLightX = 0.4;
  let targetLightY = 1.4;
  let boostEnergy = 0;
  let boostTarget = 0;

  return {
    group,
    setShake: (intensity) => {
      const clamped = Math.min(Math.max(intensity, 0), 1);
      group.position.set(
        Math.sin(clamped * 80) * 0.015 * clamped,
        Math.cos(clamped * 63) * 0.011 * clamped,
        0,
      );
      group.rotation.z = bankCurrent + Math.sin(clamped * 120) * 0.01 * clamped;
    },
    setBank: (rollRad) => {
      bankCurrent += (rollRad - bankCurrent) * 0.1;
      group.rotation.z = bankCurrent;
    },
    setCelestialLighting: (state) => {
      boostTarget = state.boostActive ? 1 : 0;
      const prox = Math.min(Math.max(state.proximity, 0), 1);
      if (state.env === "blackHole") {
        // 卡冈图雅炽白-暖金吸积盘以高掠射角打在舰艏防热瓦、倒角斜边、Kapton 金箔与 A 柱上
        targetLightColor.setHex(0xffbe6b);
        targetLightIntensity = 1.15 + prox * 1.45;
        targetLightX = -0.6;
        targetLightY = 3.4;
      } else if (state.env === "slingshotPlanet") {
        // 环状巨行星冷蓝反照光随飞掠轨迹真实扫过整个机鼻
        targetLightColor.setHex(0x88c8f2);
        targetLightIntensity = 1.18;
        targetLightX = state.slingOffsetX * 5.2;
        targetLightY = 2.6;
      } else if (state.env === "candidatePlanet") {
        // 海洋宜居行星蔚蓝高反照光自右前方向扫入
        targetLightColor.setHex(0x74beff);
        targetLightIntensity = 1.22;
        targetLightX = 3.6;
        targetLightY = 2.2;
      } else {
        targetLightColor.setHex(0x9ec4e8);
        targetLightIntensity = 0.62;
        targetLightX = 0.4;
        targetLightY = 2.4;
      }
    },
    update: (elapsedSeconds) => {
      // 舒缓真实的航空双闪节奏（每 ~3.5 秒轻闪一次）
      if (portStrobe !== undefined) {
        portStrobe.visible = Math.sin(elapsedSeconds * 1.7) > -0.25;
      }
      if (starboardStrobe !== undefined) {
        starboardStrobe.visible = Math.sin(elapsedSeconds * 1.7 + 1.1) > -0.25;
      }
      const breath = 0.13 + 0.03 * Math.sin(elapsedSeconds * 0.9);
      dashFillLeft.intensity = breath;
      dashFillRight.intensity = breath;

      // 平滑插值窗外天体反照光色温、强度与入射方位
      currentLightColor.lerp(targetLightColor, 0.045);
      celestialLight.color.lerp(currentLightColor, 0.2);
      celestialLight.intensity += (targetLightIntensity - celestialLight.intensity) * 0.05;
      celestialLight.position.x += (targetLightX - celestialLight.position.x) * 0.06;
      celestialLight.position.y += (targetLightY - celestialLight.position.y) * 0.06;

      // 飞行加速时柔和点亮冷青 RCS 喷口喷焰与机鼻反光
      boostEnergy += (boostTarget - boostEnergy) * 0.12;
      boostHullLight.intensity = boostEnergy * (1.2 + 0.25 * Math.sin(elapsedSeconds * 28));
      boostPlumeMat.opacity = boostEnergy * (0.48 + 0.16 * Math.sin(elapsedSeconds * 34));
      for (const plume of boostPlumes) {
        plume.visible = boostEnergy > 0.03;
        plume.scale.set(1, 0.8 + boostEnergy * 0.5, 1);
      }
    },
    setAlert: (level) => {
      alertMaterial.opacity = Math.min(Math.max(level, 0), 1) * 0.55;
    },
    dispose: () => {
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      for (const texture of textures) texture.dispose();
    },
  };
}
