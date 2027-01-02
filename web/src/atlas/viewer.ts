import {
  Box3, Color, type CompressedPixelFormat, CompressedTexture, DataTexture, DirectionalLight, HemisphereLight,
  LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, NeutralToneMapping,
  OrthographicCamera, PCFSoftShadowMap, PlaneGeometry, RepeatWrapping, RGBAFormat, Scene,
  ShadowMaterial, Spherical, Texture, Vector2, Vector3, WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { DDSLoader } from 'three/addons/loaders/DDSLoader.js'
import { decodeDDS } from './picturesDDS'
import type { AtlasUnit } from './types'
import { readS3O } from './viewerS3O'

async function fetchAsset(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error('Missing model asset')
  return response
}

function ddsTexture(buffer: ArrayBuffer, renderer: WebGLRenderer) {
  if (renderer.extensions.has('WEBGL_compressed_texture_s3tc')) {
    const { width, height, format, mipmaps } = new DDSLoader().parse(buffer, true)
    if (format !== RGBAFormat && mipmaps.length) {
      const texture = new CompressedTexture(mipmaps, width, height, format as CompressedPixelFormat)
      if (mipmaps.length === 1) texture.minFilter = LinearFilter
      return texture
    }
  }
  // Mobile GPUs often lack native S3TC support.
  const { data, width, height } = decodeDDS(buffer)
  const texture = new DataTexture(new Uint8Array(data.buffer), width, height)
  texture.generateMipmaps = true
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  return texture
}

async function loadTexture(url: string, renderer: WebGLRenderer, signal: AbortSignal) {
  const response = await fetchAsset(url, signal)
  let texture: Texture
  if (/\.dds($|\?)/i.test(url)) {
    texture = ddsTexture(await response.arrayBuffer(), renderer)
    // BAR's DDS atlases use the opposite vertical origin to the custom PNG skins.
    texture.repeat.y = -1
    texture.offset.y = 1
  } else {
    // RGB under zero alpha contains the body paint. Never premultiply this texture.
    const bitmap = await createImageBitmap(await response.blob(), {
      premultiplyAlpha: 'none', colorSpaceConversion: 'none',
    })
    texture = new Texture(bitmap)
    texture.flipY = false
    texture.addEventListener('dispose', () => bitmap.close())
  }
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
  texture.needsUpdate = true
  return texture
}

function paint(color: string, map?: Texture, secondary?: Texture) {
  if (!map) return new MeshStandardMaterial({ color, roughness: 0.5 })
  const material = new MeshStandardMaterial({ map, roughnessMap: secondary ?? null, roughness: 0.58 })
  // Spring packs team paint into diffuse alpha. The other map supplies emission,
  // gloss and cutout in R, G and A respectively. Keep Three's lighting and shadows.
  material.onBeforeCompile = shader => {
    shader.uniforms.team = { value: new Color(color) }
    shader.fragmentShader = 'uniform vec3 team;\n' + shader.fragmentShader
      .replace('#include <map_fragment>', `
        vec4 body = sRGBTransferEOTF(texture2D(map, vMapUv));
        diffuseColor.rgb = mix(body.rgb, team, body.a);
      `)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = roughness;
        #ifdef USE_ROUGHNESSMAP
          vec4 mask = texture2D(roughnessMap, vRoughnessMapUv);
          if (mask.a < 0.5) discard;
          roughnessFactor = 0.8 - mask.g * 0.52;
          totalEmissiveRadiance += diffuseColor.rgb * mask.r * 4.0;
        #endif
      `)
  }
  return material
}

let sharedRenderer: WebGLRenderer | undefined
let sharedContextLost = false

function getSharedRenderer(): WebGLRenderer {
  if (sharedRenderer && !sharedContextLost) {
    const gl = sharedRenderer.getContext?.()
    if (!gl?.isContextLost?.()) return sharedRenderer
    sharedRenderer.dispose()
    sharedRenderer = undefined
  }
  sharedContextLost = false
  const renderer = new WebGLRenderer({ alpha: true, antialias: true })
  renderer.toneMapping = NeutralToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFSoftShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.domElement.addEventListener('webglcontextlost', event => {
    event.preventDefault()
    sharedContextLost = true
  })
  sharedRenderer = renderer
  return renderer
}

export function mountViewer(
  host: HTMLElement,
  model: NonNullable<AtlasUnit['model']>,
  color: string,
  onStatus: (state: 'ready' | 'error') => void,
  initialInteractive = true,
) {
  const request = new AbortController()
  const { signal } = request
  const cleanups: (() => void)[] = []
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 24)
  let controls: OrbitControls | undefined
  let activeCanvas: HTMLCanvasElement | undefined
  let interactive = initialInteractive
  let frame = 0
  let rotating = false
  let previousTime = 0

  function applyInteractive() {
    if (controls) controls.enabled = interactive
    if (activeCanvas) {
      activeCanvas.style.touchAction = interactive ? 'none' : 'pan-y'
      activeCanvas.style.cursor = interactive ? 'grab' : 'default'
    }
  }
  function setInteractive(enabled: boolean) {
    interactive = enabled
    applyInteractive()
  }
  function spin(time: number) {
    if (!controls || !rotating || signal.aborted) return
    controls.autoRotate = true
    controls.update(Math.min(0.05, (time - previousTime) / 1000))
    previousTime = time
    frame = requestAnimationFrame(spin)
  }
  function rotate(enabled: boolean) {
    rotating = enabled
    cancelAnimationFrame(frame)
    if (controls) controls.autoRotate = enabled
    if (enabled) frame = requestAnimationFrame(spin)
  }
  function dispose() {
    if (signal.aborted) return
    request.abort()
    cancelAnimationFrame(frame)
    for (const cleanup of cleanups.reverse()) cleanup()
  }

  async function start() {
    const renderer = getSharedRenderer()
    const canvas = renderer.domElement
    activeCanvas = canvas
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault()
      if (signal.aborted) return
      sharedContextLost = true
      dispose()
      onStatus('error')
    }, { signal })
    cleanups.push(() => {
      if (canvas.parentNode === host) canvas.remove()
      renderer.renderLists.dispose()
    })
    const texture = async (url?: string) => {
      if (!url) return
      const skin = await loadTexture(url, renderer, signal).catch(() => undefined)
      if (!skin) return
      if (signal.aborted) { skin.dispose(); return }
      cleanups.push(() => skin.dispose())
      return skin
    }
    const [data, diffuse, secondary] = await Promise.all([
      fetchAsset(model.url, signal).then(response => response.arrayBuffer()),
      texture(model.texture),
      texture(model.secondary),
    ])
    if (signal.aborted) return

    const geometry = readS3O(data).center()
    const size = geometry.boundingBox!.getSize(new Vector3())
    const span = Math.max(size.x, size.y, size.z)
    if (!span) throw new Error('Empty model')
    geometry.scale(2 / span, 2 / span, 2 / span)
    const scene = new Scene()
    const mesh = new Mesh(geometry, paint(color, diffuse, secondary))
    mesh.castShadow = mesh.receiveShadow = true
    const key = new DirectionalLight(0xffedd7, 3.3)
    key.position.set(-3, 6, 4)
    key.castShadow = true
    key.shadow.mapSize.set(1024, 1024)
    key.shadow.normalBias = 0.005
    key.shadow.bias = -0.00025
    Object.assign(key.shadow.camera, { top: 2, left: -2, bottom: -2, right: 2, far: 14 })
    key.shadow.camera.updateProjectionMatrix()
    const rim = new DirectionalLight(0x9cceff, 4.5)
    rim.position.set(2, 3, -4)
    const fill = new DirectionalLight(0xc5e0ff, 1.5)
    fill.position.set(5, 1, 2)
    const floor = new Mesh(new PlaneGeometry(7, 7), new ShadowMaterial({ opacity: 0.42 }))
    // Fade the shadow into the transparent background as it leaves the footprint.
    floor.material.onBeforeCompile = shader => {
      shader.uniforms.footprint = { value: new Vector2(size.x / span + 0.22, size.z / span + 0.22) }
      shader.vertexShader = 'varying vec2 surface;\n' + shader.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n surface = position.xy;')
      shader.fragmentShader = 'varying vec2 surface; uniform vec2 footprint;\n' + shader.fragmentShader
        .replace('#include <tonemapping_fragment>', `
          float radius = length(surface / footprint);
          gl_FragColor.a = (0.24 + gl_FragColor.a) * (1.0 - smoothstep(0.1, 1.35, radius));
        `)
    }
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -size.y / span - 0.005
    floor.receiveShadow = true
    scene.add(mesh, key, rim, fill, floor, new HemisphereLight(0xeaf5ff, 0xaba2a2, 1.5))
    cleanups.push(() => {
      key.shadow.dispose()
      geometry.dispose()
      mesh.material.dispose()
      floor.geometry.dispose()
      floor.material.dispose()
    })
    renderer.toneMapping = NeutralToneMapping
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = PCFSoftShadowMap
    renderer.shadowMap.autoUpdate = false
    renderer.shadowMap.needsUpdate = true
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))

    // Frame actual vertices, so long barrels and narrow antennae still fit.
    const tall = size.y > Math.max(size.x, size.z) * 0.95
    camera.position.set(tall ? 0.55 : 0.92, tall ? 0.32 : 0.72, 1).normalize().multiplyScalar(6)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    const bounds = new Box3()
    const pos = geometry.getAttribute('position')
    const point = new Vector3()
    for (let i = 0; i < pos.count; i++) {
      bounds.expandByPoint(point.fromBufferAttribute(pos, i).applyMatrix4(camera.matrixWorldInverse))
    }
    const center = bounds.getCenter(new Vector3()).applyMatrix4(camera.matrixWorld)
    const extent = bounds.getSize(new Vector3())
    const draw = () => renderer.render(scene, camera)
    const resize = () => {
      const { clientWidth: width, clientHeight: height } = host
      if (!width || !height) return
      const aspect = width / height
      const half = Math.max(extent.x / aspect, extent.y) * 0.62
      camera.top = half
      camera.bottom = -half
      camera.right = half * aspect
      camera.left = -camera.right
      camera.updateProjectionMatrix()
      renderer.setSize(width, height, false)
      draw()
    }

    Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%', cursor: 'grab' })
    canvas.tabIndex = 0
    canvas.setAttribute('role', 'application')
    canvas.setAttribute('aria-roledescription', '3D model viewer')
    canvas.setAttribute('aria-label', '3D model. Use arrow keys to rotate, plus and minus to zoom, Home to reset.')
    canvas.addEventListener('keydown', event => {
      if (!controls || event.altKey || event.ctrlKey || event.metaKey) return
      const orbit = new Spherical().setFromVector3(camera.position.clone().sub(controls.target))
      switch (event.key) {
        case 'ArrowLeft': orbit.theta -= 0.15; break
        case 'ArrowRight': orbit.theta += 0.15; break
        case 'ArrowUp': orbit.phi -= 0.15; break
        case 'ArrowDown': orbit.phi += 0.15; break
        case '=':
        case '+': camera.zoom = Math.min(controls.maxZoom, camera.zoom * 1.15); break
        case '-': camera.zoom = Math.max(controls.minZoom, camera.zoom / 1.15); break
        case 'Home': controls.reset(); event.preventDefault(); return
        default: return
      }
      event.preventDefault()
      camera.position.setFromSpherical(orbit.makeSafe()).add(controls.target)
      camera.updateProjectionMatrix()
      controls.update()
      draw()
    }, { signal })
    host.append(canvas)
    camera.position.add(center)
    controls = new OrbitControls(camera, canvas)
    controls.target.copy(center)
    controls.enablePan = false
    controls.minZoom = 0.35
    controls.maxZoom = 4
    controls.autoRotateSpeed = 1.75
    controls.update()
    controls.saveState()
    applyInteractive()
    controls.addEventListener('start', () => { if (interactive) canvas.style.cursor = 'grabbing' })
    controls.addEventListener('end', () => { canvas.style.cursor = interactive ? 'grab' : 'default' })
    controls.addEventListener('change', draw)
    const observer = new ResizeObserver(resize)
    observer.observe(host)
    cleanups.push(() => {
      controls?.dispose()
      observer.disconnect()
    })
    resize()
    rotate(rotating)
    onStatus('ready')
  }

  start().catch(() => {
    if (signal.aborted) return
    dispose()
    onStatus('error')
  })
  return { reset: () => controls?.reset(), rotate, setInteractive, dispose }
}
