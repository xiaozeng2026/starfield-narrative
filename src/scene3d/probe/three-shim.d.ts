/**
 * 本地最小类型声明，为 scene3d 层（帧率探针 + 背景星野）服务。
 * three 0.187 不自带 .d.ts，且项目不允许新增 @types/three 依赖。
 * 只声明本项目实际用到的 API，不覆盖全部 three。
 */

declare module "three" {
  export interface Vector3Like {
    x: number;
    y: number;
    z: number;
    set(x: number, y: number, z: number): void;
    copy(value: Vector3Like): void;
  }

  export interface EulerLike {
    x: number;
    y: number;
    z: number;
    order: string;
    set(x: number, y: number, z: number): void;
    copy(value: EulerLike): void;
  }

  export class Vector2 {
    constructor(x?: number, y?: number);
    x: number;
    y: number;
  }

  export class Color {
    constructor(value?: number);
    setHex(hex: number): this;
    setRGB(r: number, g: number, b: number): this;
    lerp(color: Color, alpha: number): this;
  }

  export class Scene {
    background: Color | null;
    add(...objects: object[]): void;
    remove(object: object): void;
  }

  export class Group {
    position: Vector3Like;
    rotation: EulerLike;
    scale: Vector3Like;
    visible: boolean;
    add(...objects: object[]): void;
    remove(object: object): void;
  }

  export class PerspectiveCamera {
    constructor(fov?: number, aspect?: number, near?: number, far?: number);
    aspect: number;
    fov: number;
    position: Vector3Like;
    rotation: EulerLike;
    lookAt(x: number, y: number, z: number): void;
    updateProjectionMatrix(): void;
  }

  export class BufferAttribute {
    constructor(array: Float32Array, itemSize: number);
    array: Float32Array;
    count: number;
    needsUpdate: boolean;
  }

  export class BufferGeometry {
    setAttribute(name: string, attribute: BufferAttribute): void;
    getAttribute(name: string): BufferAttribute | undefined;
    computeVertexNormals(): void;
    dispose(): void;
  }

  export class BoxGeometry {
    constructor(width?: number, height?: number, depth?: number);
    dispose(): void;
  }

  export class CylinderGeometry {
    constructor(
      radiusTop?: number,
      radiusBottom?: number,
      height?: number,
      radialSegments?: number,
      heightSegments?: number,
      openEnded?: boolean,
    );
    dispose(): void;
  }

  export class TorusGeometry {
    constructor(
      radius?: number,
      tube?: number,
      radialSegments?: number,
      tubularSegments?: number,
    );
    dispose(): void;
  }

  export class CanvasTexture {
    constructor(canvas: HTMLCanvasElement);
    colorSpace: string;
    wrapS: number;
    wrapT: number;
    mapping: number;
    repeat: { set(x: number, y: number): void };
    needsUpdate: boolean;
    dispose(): void;
  }

  export class EdgesGeometry {
    constructor(
      geometry: BoxGeometry | SphereGeometry | IcosahedronGeometry | PlaneGeometry | CylinderGeometry,
    );
    dispose(): void;
  }

  export class IcosahedronGeometry {
    constructor(radius?: number, detail?: number);
    getAttribute(name: string): BufferAttribute | undefined;
    computeVertexNormals(): void;
    dispose(): void;
  }

  export class LineBasicMaterial {
    constructor(parameters?: {
      color?: number;
      transparent?: boolean;
      opacity?: number;
    });
    opacity: number;
    dispose(): void;
  }

  export class LineSegments {
    constructor(geometry: BufferGeometry | EdgesGeometry, material: LineBasicMaterial);
    position: Vector3Like;
    rotation: EulerLike;
    scale: Vector3Like;
    visible: boolean;
  }

  export class PointsMaterial {
    constructor(parameters?: {
      color?: number;
      size?: number;
      sizeAttenuation?: boolean;
      transparent?: boolean;
      opacity?: number;
      depthWrite?: boolean;
    });
    dispose(): void;
  }

  export class ShaderMaterial {
    constructor(parameters?: {
      uniforms?: Record<string, { value: number | CanvasTexture | Vector2 }>;
      vertexShader?: string;
      fragmentShader?: string;
      transparent?: boolean;
      depthWrite?: boolean;
      depthTest?: boolean;
      blending?: number;
      side?: number;
    });
    uniforms: Record<string, { value: number | CanvasTexture | Vector2 }>;
    dispose(): void;
  }

  export class Points {
    constructor(
      geometry?: BufferGeometry,
      material?: PointsMaterial | ShaderMaterial,
    );
    rotation: { x: number; y: number; z: number };
    visible: boolean;
  }

  export class SphereGeometry {
    constructor(radius?: number, widthSegments?: number, heightSegments?: number);
    dispose(): void;
  }

  export class RingGeometry {
    constructor(
      innerRadius?: number,
      outerRadius?: number,
      thetaSegments?: number,
      phiSegments?: number,
    );
    dispose(): void;
  }

  export class PlaneGeometry {
    constructor(width?: number, height?: number, widthSegments?: number, heightSegments?: number);
    getAttribute(name: string): BufferAttribute | undefined;
    computeVertexNormals(): void;
    dispose(): void;
  }

  export class MeshBasicMaterial {
    constructor(parameters?: {
      color?: number;
      map?: CanvasTexture;
      transparent?: boolean;
      opacity?: number;
      blending?: number;
      side?: number;
      depthWrite?: boolean;
      depthTest?: boolean;
    });
    opacity: number;
    dispose(): void;
  }

  export class MeshStandardMaterial {
    constructor(parameters?: {
      color?: number;
      roughness?: number;
      metalness?: number;
      map?: CanvasTexture;
      bumpMap?: CanvasTexture;
      bumpScale?: number;
      roughnessMap?: CanvasTexture;
      envMap?: CanvasTexture;
      envMapIntensity?: number;
      emissive?: number;
      emissiveMap?: CanvasTexture;
      emissiveIntensity?: number;
      transparent?: boolean;
      opacity?: number;
      side?: number;
      depthWrite?: boolean;
    });
    emissiveIntensity: number;
    opacity: number;
    dispose(): void;
  }

  export class Shape {
    constructor();
    moveTo(x: number, y: number): this;
    lineTo(x: number, y: number): this;
    closePath(): this;
  }

  export class ExtrudeGeometry {
    constructor(
      shape: Shape,
      options?: {
        depth?: number;
        bevelEnabled?: boolean;
        bevelThickness?: number;
        bevelSize?: number;
        bevelSegments?: number;
        steps?: number;
      },
    );
    center(): this;
    dispose(): void;
  }

  export class DirectionalLight {
    constructor(color?: number, intensity?: number);
    color: Color;
    position: Vector3Like;
    intensity: number;
    castShadow: boolean;
    shadow: {
      mapSize: { width: number; height: number };
      camera: {
        left: number;
        right: number;
        top: number;
        bottom: number;
        near: number;
        far: number;
      };
      bias: number;
      normalBias: number;
    };
  }

  export class HemisphereLight {
    constructor(skyColor?: number, groundColor?: number, intensity?: number);
    color: Color;
    groundColor: Color;
    intensity: number;
  }

  export class PointLight {
    constructor(color?: number, intensity?: number, distance?: number, decay?: number);
    color: Color;
    position: Vector3Like;
    intensity: number;
  }

  export class Mesh {
    constructor(
      geometry?:
        | SphereGeometry
        | RingGeometry
        | BoxGeometry
        | IcosahedronGeometry
        | PlaneGeometry
        | CylinderGeometry
        | TorusGeometry
        | ExtrudeGeometry,
      material?: MeshBasicMaterial | MeshStandardMaterial | ShaderMaterial,
    );
    position: Vector3Like;
    rotation: EulerLike;
    scale: Vector3Like;
    visible: boolean;
    renderOrder: number;
    castShadow: boolean;
    receiveShadow: boolean;
  }

  export class WebGLRenderer {
    constructor(parameters?: {
      antialias?: boolean;
      alpha?: boolean;
      canvas?: HTMLCanvasElement;
      context?: WebGL2RenderingContext;
    });
    domElement: HTMLCanvasElement;
    setPixelRatio(value: number): void;
    setSize(width: number, height: number): void;
    render(scene: Scene, camera: PerspectiveCamera): void;
    dispose(): void;
    toneMapping: number;
    toneMappingExposure: number;
    outputColorSpace: string;
    shadowMap: {
      enabled: boolean;
      type: number;
    };
  }

  export const ACESFilmicToneMapping: number;
  export const NoToneMapping: number;
  export const SRGBColorSpace: string;
  export const AdditiveBlending: number;
  export const NormalBlending: number;
  export const DoubleSide: number;
  export const BackSide: number;
  export const RepeatWrapping: number;
  export const EquirectangularReflectionMapping: number;
  export const PCFSoftShadowMap: number;
  export const PCFShadowMap: number;
}

declare module "three/addons/postprocessing/EffectComposer.js" {
  import type { WebGLRenderer } from "three";
  export class EffectComposer {
    constructor(renderer: WebGLRenderer);
    addPass(pass: object): void;
    setSize(width: number, height: number): void;
    setPixelRatio(value: number): void;
    render(): void;
    dispose(): void;
  }
}

declare module "three/addons/postprocessing/RenderPass.js" {
  import type { PerspectiveCamera, Scene } from "three";
  export class RenderPass {
    constructor(scene: Scene, camera: PerspectiveCamera);
  }
}

declare module "three/addons/postprocessing/UnrealBloomPass.js" {
  import type { Vector2 } from "three";
  export class UnrealBloomPass {
    constructor(resolution: Vector2, strength?: number, radius?: number, threshold?: number);
    enabled: boolean;
    strength: number;
    setSize(width: number, height: number): void;
    dispose(): void;
  }
}

declare module "three/addons/postprocessing/ShaderPass.js" {
  export class ShaderPass {
    constructor(shader: {
      uniforms: Record<string, { value: unknown }>;
      vertexShader: string;
      fragmentShader: string;
    });
    enabled: boolean;
    uniforms: Record<string, { value: unknown }>;
    dispose(): void;
  }
}

declare module "three/addons/postprocessing/OutputPass.js" {
  export class OutputPass {
    constructor();
  }
}
