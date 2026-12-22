import {
  BAR_WATER_DEPTH as limits, classifyWaterDepthBand, isUnitClassPassableAtDepth,
  normalizedHeightToElmos, type WaterUnitFilterId,
} from '@within-reason/shared';

export interface HeightmapSampleGrid {
  width: number;
  height: number;
  pixels: Uint8Array;
  histogram: Uint32Array;
}

export interface WaterLavaRenderParams {
  minHeight: number;
  maxHeight: number;
  waterLevel: number;
  lavaActive: boolean;
  lavaLevel: number;
  unitFilter: WaterUnitFilterId;
  overlayOpacity: number;
  timeSec: number;
}

const canvasElement = () => document.createElement('canvas');

export function extractHeightmapSampleGrid(source: CanvasImageSource, maxDim = 256): HeightmapSampleGrid | null {
  try {
    const image = source as HTMLImageElement;
    const w = image.naturalWidth || image.width;
    const h = image.naturalHeight || image.height;
    const scale = Math.min(1, maxDim / Math.max(w, h));
    const canvas = canvasElement();
    const width = canvas.width = Math.max(1, Math.round(w * scale));
    const height = canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, width, height);
    const { data } = ctx.getImageData(0, 0, width, height);
    const pixels = new Uint8Array(width * height);
    const histogram = new Uint32Array(256);
    for (let i = 0; i < pixels.length; i++) {
      pixels[i] = data[4 * i];
      histogram[pixels[i]]++;
    }
    return { width, height, pixels, histogram };
  } catch {
    return null;
  }
}

export function sampleHeightAtNormalized(grid: HeightmapSampleGrid, u: number, v: number, min: number, max: number) {
  const index = (p: number, size: number) => Math.max(0, Math.min(size - 1, Math.floor(p * size)));
  const value = grid.pixels[index(v, grid.height) * grid.width + index(u, grid.width)];
  return normalizedHeightToElmos(value / 255, min, max);
}

const colors = {
  dry: [0, 0, 0, 0], tick_shallow: [162, 251, 223, 146], land_fordable: [62, 209, 198, 162],
  ford_and_ship: [4, 173, 218, 185], ford_and_sub: [28, 105, 216, 195], deep: [12, 43, 117, 212],
  accessible: [35, 224, 165, 157], slow: [252, 185, 70, 162], blocked: [44, 23, 52, 201],
  coast: [255, 210, 70, 238], molten: [199, 38, 10, 225],
};

export function buildWaterLavaLut(p: WaterLavaRenderParams) {
  const lut = new Uint8ClampedArray(1024);
  for (let i = 0; i < 256; i++) {
    const d = p.waterLevel - normalizedHeightToElmos(i / 255, p.minHeight, p.maxHeight);
    let color = colors[classifyWaterDepthBand(d)];
    if (p.lavaActive) {
      const t = Math.min(1, (d + p.lavaLevel) / 30);
      color = t <= 0 ? colors.dry : colors.coast.map((c, j) => c + (colors.molten[j] - c) * t);
    } else if (p.unitFilter !== 'all') {
      if (!isUnitClassPassableAtDepth(p.unitFilter, d)) color = colors.blocked;
      else if (p.unitFilter === 'bots_tanks' && d > limits.DEPTH_MOD_START) color = colors.slow;
      else color = colors.accessible;
    }
    lut.set(color, i * 4);
    lut[i * 4 + 3] = color[3] * p.overlayOpacity;
  }
  return lut;
}

const filters: WaterUnitFilterId[] = ['all', 'bots_tanks', 'ticks', 'ships', 'subs', 'amphib_hover'];
const vertex = `
attribute vec2 pos;
varying vec2 uv;
void main() {
  uv = (pos + 1.0) * 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}`;
const fragment = `
precision highp float;
varying vec2 uv;
uniform sampler2D terrain, heights;
uniform vec2 bounds;
uniform float water, lava, opacity, seconds;
uniform bool lethal;
uniform int unit;
${Object.entries(colors).map(([key, rgba]) => 'const vec4 c_' + key + ' = vec4(' +
  rgba.map(n => n.toFixed(1)).join(',') + ') / 255.0;').join('\n')}
void main() {
  float h = mix(bounds.x, bounds.y, texture2D(heights, uv).r);
  float d = water - h;
  vec4 tint = c_dry;
  if (lethal) {
    float z = d + lava;
    if (z > 0.0) {
      tint = mix(c_coast, c_molten, min(1.0, z / 30.0));
      vec2 flow = uv * 48.0;
      float wave = sin(flow.x + 2.0 * sin(flow.y + seconds)) * sin(flow.y - seconds * 0.7);
      tint.g += 0.04 * wave + 0.025 * sin(3.7 * (flow.x + flow.y) + wave * 5.0);
    }
  } else if (unit != 0) {
    bool blocked = (unit == 1 && d > ${limits.MAX_SHALLOW}.0) || (unit == 2 && d > ${limits.TICK}.0)
      || (unit == 3 && d < ${limits.MIN_SHALLOW}.0) || (unit == 4 && d < ${limits.SUBMERGED}.0);
    tint = blocked ? c_blocked : (unit == 1 && d > ${limits.DEPTH_MOD_START}.0 ? c_slow : c_accessible);
  } else if (d > 0.0) {
    tint = d <= ${limits.TICK}.0 ? c_tick_shallow : d < ${limits.MIN_SHALLOW}.0 ? c_land_fordable
      : d <= ${limits.SUBMERGED}.0 ? c_ford_and_ship : d <= ${limits.MAX_SHALLOW}.0 ? c_ford_and_sub : c_deep;
    float rim = min(d, min(abs(d - ${limits.MIN_SHALLOW}.0), abs(d - ${limits.MAX_SHALLOW}.0)));
    tint.rgb += 0.2 * (1.0 - smoothstep(0.0, 0.8, rim));
  }
  gl_FragColor = vec4(mix(texture2D(terrain, uv).rgb, tint.rgb, tint.a * opacity), 1.0);
}`;

function createGpu(gl: WebGLRenderingContext) {
  const program = gl.createProgram()!;
  const buffer = gl.createBuffer();
  const textures = [gl.createTexture(), gl.createTexture()];
  function destroy() {
    textures.forEach(texture => gl.deleteTexture(texture));
    gl.deleteBuffer(buffer);
    gl.deleteProgram(program);
  }
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('WebGL program unavailable');
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const pos = gl.getAttribLocation(program, 'pos');
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    const uniform = (key: string) => gl.getUniformLocation(program, key);
    gl.uniform1i(uniform('terrain'), 0);
    gl.uniform1i(uniform('heights'), 1);
    return {
      destroy,
      upload(images: CanvasImageSource[]) {
        images.forEach((image, i) => {
          gl.activeTexture(gl.TEXTURE0 + i);
          gl.bindTexture(gl.TEXTURE_2D, textures[i]);
          for (const param of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
            gl.texParameteri(gl.TEXTURE_2D, param, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image as TexImageSource);
        });
        if (gl.getError() !== gl.NO_ERROR) throw new Error('Texture upload failed');
      },
      draw(p: WaterLavaRenderParams) {
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        gl.uniform2f(uniform('bounds'), normalizedHeightToElmos(0, p.minHeight, p.maxHeight),
          normalizedHeightToElmos(1, p.minHeight, p.maxHeight));
        gl.uniform1f(uniform('water'), p.waterLevel);
        gl.uniform1f(uniform('lava'), p.lavaLevel);
        gl.uniform1f(uniform('opacity'), p.overlayOpacity);
        gl.uniform1f(uniform('seconds'), p.timeSec);
        gl.uniform1i(uniform('lethal'), Number(p.lavaActive));
        gl.uniform1i(uniform('unit'), filters.indexOf(p.unitFilter));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
    };
  } catch (err) {
    destroy();
    throw err;
  }
}

export class WaterLavaCanvasRenderer {
  private gpu?: ReturnType<typeof createGpu>;
  private canvas: HTMLCanvasElement;
  private tint: HTMLCanvasElement;
  private base: CanvasImageSource | null = null;
  private heights: CanvasImageSource | null = null;
  private grid: HeightmapSampleGrid | null = null;

  constructor(private makeCanvas = canvasElement) {
    this.canvas = makeCanvas();
    this.tint = makeCanvas();
    try {
      const gl = this.canvas.getContext('webgl', { antialias: false, alpha: false });
      if (gl) {
        this.gpu = createGpu(gl);
        this.canvas.addEventListener('webglcontextlost', this.fallback);
      }
    } catch {
      this.fallback();
    }
  }

  get backend() { return this.gpu ? 'webgl' as const : 'canvas2d' as const; }

  private fallback = () => {
    this.canvas.removeEventListener?.('webglcontextlost', this.fallback);
    this.gpu?.destroy();
    this.gpu = undefined;
    this.canvas = this.makeCanvas();
  };

  setTextures(base: CanvasImageSource | null, heights: CanvasImageSource | null, grid?: HeightmapSampleGrid | null) {
    if (this.base === base && this.heights === heights && grid === this.grid) return;
    this.base = base;
    this.heights = heights;
    this.grid = grid ?? (heights && extractHeightmapSampleGrid(heights));
    if (this.gpu && heights) {
      try { this.gpu.upload([base ?? heights, heights]); } catch { this.fallback(); }
    }
  }

  render(width: number, height: number, params: WaterLavaRenderParams) {
    if (!this.grid && !this.heights) return null;
    if (this.gpu && !this.heights) this.fallback();
    const canvas = this.canvas;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    if (this.gpu) {
      this.gpu.draw(params);
      return canvas;
    }
    const ctx = canvas.getContext('2d');
    const tint = this.tint.getContext('2d');
    if (!ctx || !tint || !this.grid) return null;
    ctx.clearRect(0, 0, width, height);
    const base = this.base ?? this.heights;
    if (base) ctx.drawImage(base, 0, 0, width, height);
    const grid = this.grid;
    this.tint.width = grid.width;
    this.tint.height = grid.height;
    const image = tint.createImageData(grid.width, grid.height);
    const lut = buildWaterLavaLut(params);
    for (let i = 0; i < grid.pixels.length; i++) {
      const offset = grid.pixels[i] * 4;
      for (let j = 0; j < 4; j++) image.data[4 * i + j] = lut[offset + j];
    }
    tint.putImageData(image, 0, 0);
    ctx.drawImage(this.tint, 0, 0, width, height);
    return canvas;
  }

  destroy() {
    this.canvas.removeEventListener?.('webglcontextlost', this.fallback);
    this.gpu?.destroy();
    this.gpu = undefined;
    this.grid = this.base = this.heights = null;
  }
}
