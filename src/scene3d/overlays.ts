/**
 * 驾驶舱舷窗玻璃（Canopy）与第一人称 EVA 头盔面罩（Visor）SVG 叠加层。
 * 供 WebGL 主路径与 Canvas 2D 降级路径共用，零 Three.js 依赖。
 */

export function createCanopyOverlay(includeFrame: boolean): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("viewBox", "0 0 1000 620");
  svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
  svg.style.position = "absolute";
  svg.style.inset = "0";
  svg.style.width = "100%";
  svg.style.height = "100%";
  svg.style.pointerEvents = "none";

  const frame = includeFrame
    ? "<g>" +
      '<path d="M0 0 H128 L166 180 L190 620 H0 Z" fill="#101419" opacity="0.96" stroke="#2b343d" stroke-width="1.2"/>' +
      '<path d="M1000 0 H872 L834 180 L810 620 H1000 Z" fill="#101419" opacity="0.96" stroke="#2b343d" stroke-width="1.2"/>' +
      '<path d="M0 0 H1000 V20 L856 30 L144 30 L0 20 Z" fill="#161b20" opacity="0.96" stroke="#2b343d" stroke-width="1"/>' +
      '<path d="M150 34 H850" stroke="#27303a" stroke-width="4" opacity="0.7"/>' +
      '<path d="M300 44 H700 M320 53 H680 M340 62 H660" stroke="#27303a" stroke-width="2" opacity="0.55"/>' +
      '<path d="M0 620 V556 L250 532 L750 532 L1000 556 V620 Z" fill="#161b20" opacity="0.98" stroke="#2b343d" stroke-width="1.2"/>' +
      '<path d="M360 620 L392 548 L608 548 L640 620 Z" fill="#101419" stroke="#2b343d" stroke-width="1"/>' +
      '<path d="M214 300 L316 330 M214 368 L326 392" stroke="#27303a" stroke-width="2" opacity="0.6"/>' +
      '<path d="M786 300 L684 330 M786 368 L674 392" stroke="#27303a" stroke-width="2" opacity="0.6"/>' +
      "</g>"
    : "";

  const glass =
    '<g fill="none" stroke="#bfe4ec">' +
    '<path d="M0 26 Q80 38 150 22 T300 18" opacity="0.10" stroke-width="2"/>' +
    '<path d="M1000 30 Q920 44 850 26 T700 22" opacity="0.09" stroke-width="2"/>' +
    '<path d="M0 594 Q70 580 150 596 T280 600" opacity="0.08" stroke-width="2"/>' +
    '<path d="M1000 588 Q930 576 850 592 T720 598" opacity="0.08" stroke-width="2"/>' +
    "</g>" +
    '<g stroke="#cfe8ee" opacity="0.07" stroke-width="1">' +
    '<path d="M118 58 L286 74"/><path d="M136 82 L248 92"/><path d="M742 66 L904 52"/>' +
    "</g>" +
    '<g stroke="#8fa0ae" opacity="0.34" stroke-width="1" fill="none">' +
    '<path d="M414 236 H462 M414 266 H454 M414 296 H446 M414 326 H446 M414 356 H454 M414 386 H462"/>' +
    '<text x="470" y="300" fill="#8fa0ae" stroke="none" font-size="9" letter-spacing="1">0</text>' +
    '<text x="470" y="240" fill="#8fa0ae" stroke="none" font-size="8" letter-spacing="1">+10</text>' +
    '<text x="470" y="390" fill="#8fa0ae" stroke="none" font-size="8" letter-spacing="1">-10</text>' +
    "</g>" +
    '<g stroke="#bfe4ec" opacity="0.38" stroke-width="1" fill="none">' +
    '<path d="M500 296 V324 M486 310 H514 M500 304 V316"/>' +
    "</g>" +
    '<text x="26" y="604" fill="#7d8894" opacity="0.5" font-size="9" letter-spacing="2">CANOPY-01 // RCS</text>' +
    '<g stroke="#8fa0ae" opacity="0.22" stroke-width="1" fill="none">' +
    '<path d="M26 26 H74 M26 26 V58 M974 26 H926 M974 26 V58"/>' +
    "</g>";

  svg.innerHTML = frame + glass;
  return svg;
}

export interface VisorOverlay {
  readonly el: SVGSVGElement;
  update(moving: boolean, yawRad: number, pitchRad: number): void;
}

/**
 * 第一人称 EVA 头盔面罩前景：微倒角内框、顶部方位罗盘、边角呼吸冷凝、
 * 左下角倾角与步态提示。全部贴边，绝不遮挡中心视场。
 */
export function createVisorOverlay(): VisorOverlay {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("viewBox", "0 0 1000 620");
  svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
  svg.setAttribute("class", "visor-overlay");
  svg.style.position = "absolute";
  svg.style.inset = "0";
  svg.style.width = "100%";
  svg.style.height = "100%";
  svg.style.pointerEvents = "none";
  svg.style.display = "none";

  svg.innerHTML =
    '<g aria-hidden="true">' +
    '<path d="M0 0 H148 Q86 26 58 122 Q38 302 54 620 H0 Z" fill="#0a0d10" opacity="0.94"/>' +
    '<path d="M1000 0 H852 Q914 26 942 122 Q962 302 946 620 H1000 Z" fill="#0a0d10" opacity="0.94"/>' +
    '<path d="M0 0 H1000 V16 Q840 30 500 30 Q160 30 0 16 Z" fill="#0d1115" opacity="0.9"/>' +
    '<path d="M0 620 H1000 V604 Q840 590 500 590 Q160 590 0 604 Z" fill="#0d1115" opacity="0.9"/>' +
    "</g>" +
    '<g fill="none" stroke="#8fa0ae" opacity="0.42" stroke-width="1.4">' +
    '<path d="M52 128 Q74 44 150 26 H190"/>' +
    '<path d="M948 128 Q926 44 850 26 H810"/>' +
    '<path d="M52 500 Q64 576 150 596 H188"/>' +
    '<path d="M948 500 Q936 576 850 596 H812"/>' +
    "</g>" +
    '<g fill="none" stroke="#bfe4ec" opacity="0.16" stroke-width="1">' +
    '<path d="M62 140 Q82 60 154 42 H188"/>' +
    '<path d="M938 140 Q918 60 846 42 H812"/>' +
    "</g>";

  const compass = document.createElementNS("http://www.w3.org/2000/svg", "g");
  compass.setAttribute("stroke", "#8fa0ae");
  compass.setAttribute("stroke-width", "1");
  compass.setAttribute("opacity", "0.6");
  for (let index = 0; index <= 30; index += 1) {
    const x = 500 + (index - 15) * 10;
    const tall = index % 5 === 0;
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("x1", String(x));
    line.setAttribute("x2", String(x));
    line.setAttribute("y1", tall ? "50" : "56");
    line.setAttribute("y2", "64");
    compass.append(line);
  }
  const compassBase = document.createElementNS("http://www.w3.org/2000/svg", "path");
  compassBase.setAttribute("d", "M348 64 H652");
  compassBase.setAttribute("fill", "none");
  compassBase.setAttribute("stroke", "#8fa0ae");
  compassBase.setAttribute("stroke-width", "1");
  compassBase.setAttribute("opacity", "0.42");
  compass.append(compassBase);

  const headingText = document.createElementNS("http://www.w3.org/2000/svg", "text");
  headingText.setAttribute("x", "500");
  headingText.setAttribute("y", "44");
  headingText.setAttribute("fill", "#bfe4ec");
  headingText.setAttribute("font-size", "10");
  headingText.setAttribute("text-anchor", "middle");
  headingText.setAttribute("letter-spacing", "0.18em");

  const reticle = document.createElementNS("http://www.w3.org/2000/svg", "g");
  reticle.setAttribute("stroke", "#bfe4ec");
  reticle.setAttribute("stroke-width", "1");
  reticle.setAttribute("fill", "none");
  reticle.setAttribute("opacity", "0.22");
  reticle.innerHTML =
    '<path d="M500 284 V296 M500 324 V336 M484 310 H496 M504 310 H516"/>';

  const breath = document.createElementNS("http://www.w3.org/2000/svg", "g");
  breath.setAttribute("class", "visor-breath");
  breath.setAttribute("fill", "none");
  breath.setAttribute("stroke", "#cfe8ee");
  breath.setAttribute("stroke-width", "1.2");
  breath.innerHTML =
    '<path d="M70 520 Q120 546 196 552" opacity="0.18"/>' +
    '<path d="M930 526 Q884 550 808 556" opacity="0.14"/>' +
    '<path d="M76 552 Q128 572 186 576" opacity="0.1"/>';

  const tiltText = document.createElementNS("http://www.w3.org/2000/svg", "text");
  tiltText.setAttribute("x", "64");
  tiltText.setAttribute("y", "586");
  tiltText.setAttribute("fill", "#8fa0ae");
  tiltText.setAttribute("font-size", "9");
  tiltText.setAttribute("letter-spacing", "0.12em");

  const statusText = document.createElementNS("http://www.w3.org/2000/svg", "text");
  statusText.setAttribute("x", "936");
  statusText.setAttribute("y", "586");
  statusText.setAttribute("fill", "#7d8894");
  statusText.setAttribute("font-size", "9");
  statusText.setAttribute("text-anchor", "end");
  statusText.setAttribute("letter-spacing", "0.12em");
  statusText.textContent = "EVA-01 · 面罩密封 正常";

  svg.append(compass, headingText, reticle, breath, tiltText, statusText);

  return {
    el: svg,
    update: (moving, yawRad, pitchRad) => {
      const heading = ((yawRad * 180) / Math.PI + 360) % 360;
      headingText.textContent = `方位 ${String(Math.round(heading)).padStart(3, "0")}°`;
      const tilt = Math.round((pitchRad * 180) / Math.PI);
      tiltText.textContent =
        `倾角 ${tilt > 0 ? "+" : ""}${tilt}° · 步态 ${moving ? "行进" : "驻立"}`;
    },
  };
}
