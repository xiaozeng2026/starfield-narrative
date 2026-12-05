import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";

/**
 * 电影摄影机光学合成后处理 Pass（单 Pass 轻量实现，锁定 60 fps）：
 *
 * 1. 变形宽银幕水平拉丝炫光（Anamorphic Flare）：仅对超高亮星核/光子环触发克制的水平光学拉丝；
 * 2. 细腻暗部加权胶片颗粒（Film Grain）：消除纯数字渐变的“CG 塑料光滑感”；
 * 3. 镜头自然暗角 + 随窗外天体联动的微弱舷窗玻璃环境辉光（黑洞呈暖金、巨行星呈冰蓝）；
 * 4. 极细微边缘色散（Chromatic Aberration），仅在碰撞震动或靠近黑洞 1.2 r_s 时轻幅放大。
 */

export interface CinemaOpticsController {
  readonly pass: ShaderPass;
  update(params: {
    readonly elapsedSeconds: number;
    readonly aberration: number;
    readonly flareStrength: number;
    readonly glassTintR: number;
    readonly glassTintG: number;
    readonly glassTintB: number;
    readonly grainEnabled: boolean;
  }): void;
  dispose(): void;
}

const CINEMA_VS = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CINEMA_FS = `
  uniform sampler2D tDiffuse;
  uniform float uTime;
  uniform float uAberration;
  uniform float uFlareStrength;
  uniform float uGrainStrength;
  uniform float uTintR;
  uniform float uTintG;
  uniform float uTintB;
  varying vec2 vUv;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec3 brightThreshold(vec3 c) {
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float mask = smoothstep(0.74, 1.05, lum);
    return c * mask;
  }

  void main() {
    vec2 centered = vUv - 0.5;
    float radial = length(centered);

    // 1. 轻微光学边缘色散（正常态几乎不可察，碰撞或强引力场轻幅增强）
    vec2 caOffset = centered * (0.0007 + uAberration * 0.0065) * radial;
    float r = texture2D(tDiffuse, vUv + caOffset).r;
    vec4 centerSample = texture2D(tDiffuse, vUv);
    float b = texture2D(tDiffuse, vUv - caOffset).b;
    vec3 color = vec3(r, centerSample.g, b);

    // 2. 克制的变形宽银幕水平拉丝炫光（6 次轻量水平采样，仅作用于极亮光源）
    if (uFlareStrength > 0.001) {
      vec3 streak = vec3(0.0);
      streak += brightThreshold(texture2D(tDiffuse, vUv + vec2( 0.012, 0.0)).rgb) * 0.26;
      streak += brightThreshold(texture2D(tDiffuse, vUv + vec2(-0.012, 0.0)).rgb) * 0.26;
      streak += brightThreshold(texture2D(tDiffuse, vUv + vec2( 0.028, 0.0)).rgb) * 0.18;
      streak += brightThreshold(texture2D(tDiffuse, vUv + vec2(-0.028, 0.0)).rgb) * 0.18;
      streak += brightThreshold(texture2D(tDiffuse, vUv + vec2( 0.052, 0.0)).rgb) * 0.10;
      streak += brightThreshold(texture2D(tDiffuse, vUv + vec2(-0.052, 0.0)).rgb) * 0.10;
      vec3 flareTint = mix(vec3(0.72, 0.88, 1.0), vec3(uTintR, uTintG, uTintB), 0.55);
      color += streak * flareTint * uFlareStrength;
    }

    // 3. 舷窗边缘微弱弧面反光与自然光学暗角（让驾驶舱与窗外天体光线真正融为一体）
    float edgeSheen = smoothstep(0.32, 0.78, radial);
    vec3 tintColor = vec3(uTintR, uTintG, uTintB);
    color += tintColor * edgeSheen * 0.032;

    float vignette = 1.0 - smoothstep(0.46, 0.92, radial) * 0.24;
    color *= vignette;

    // 4. 细腻 IMAX 暗部加权胶片微颗粒（在暗部略微显现，高光处收敛，抹除数码光滑感）
    if (uGrainStrength > 0.0001) {
      float n = hash12(gl_FragCoord.xy + fract(uTime * 17.3) * 193.0) - 0.5;
      float lum = dot(color, vec3(0.299, 0.587, 0.114));
      float shadowWeight = 1.0 - smoothstep(0.08, 0.72, lum) * 0.65;
      color += vec3(n * uGrainStrength * shadowWeight);
    }

    gl_FragColor = vec4(max(color, 0.0), centerSample.a);
  }
`;

export function createCinemaOpticsPass(): CinemaOpticsController {
  const uniforms = {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uAberration: { value: 0 },
    uFlareStrength: { value: 0.28 },
    uGrainStrength: { value: 0.024 },
    uTintR: { value: 0.62 },
    uTintG: { value: 0.82 },
    uTintB: { value: 1.0 },
  };
  const pass = new ShaderPass({
    uniforms,
    vertexShader: CINEMA_VS,
    fragmentShader: CINEMA_FS,
  });

  const setUniform = (key: string, value: number): void => {
    const entry = pass.uniforms[key];
    if (entry !== undefined) entry.value = value;
  };

  return {
    pass,
    update: (params) => {
      setUniform("uTime", params.elapsedSeconds);
      setUniform("uAberration", params.aberration);
      setUniform("uFlareStrength", params.flareStrength);
      setUniform("uGrainStrength", params.grainEnabled ? 0.024 : 0);
      setUniform("uTintR", params.glassTintR);
      setUniform("uTintG", params.glassTintG);
      setUniform("uTintB", params.glassTintB);
    },
    dispose: () => {
      pass.dispose();
    },
  };
}
