import { BufferGeometry, InterleavedBuffer, InterleavedBufferAttribute } from 'three'

/** Flatten the S3O piece tree in its bind pose, preserving authored normals and UV seams. */
export function readS3O(buffer: ArrayBuffer): BufferGeometry {
  const data = new DataView(buffer)
  const uint = (offset: number) => data.getUint32(offset, true)
  const float = (offset: number) => data.getFloat32(offset, true)
  const text = new TextDecoder()
  if (buffer.byteLength < 52 || text.decode(new Uint8Array(buffer, 0, 12)) !== 'Spring unit\0' || uint(12) !== 0) {
    throw new Error('Expected an S3O v0 model')
  }

  const root = uint(36)
  const radius = float(16)
  let repairNormals = false
  const vertices: number[] = []
  const triangles: number[] = []
  const visited = new Set<number>()
  const stack = [{ offset: root, x: 0, y: 0, z: 0 }]
  while (stack.length) {
    const parent = stack.pop()!
    const p = parent.offset
    if (p < 52 || visited.has(p) || uint(p + 20) !== 0) throw new Error('Invalid S3O piece')
    visited.add(p)
    const x = parent.x + float(p + 40)
    const y = parent.y + float(p + 44)
    const z = parent.z + float(p + 48)
    // BAR parks optional awards and retractable covers below the unit until activated by scripts.
    if (p !== root && radius > 0 && y < -1.2 * radius) continue

    const children = uint(p + 4)
    const table = uint(p + 8)
    if (children + stack.length + visited.size > buffer.byteLength / 52) throw new Error('Invalid S3O hierarchy')
    for (let i = 0; i < children; i++) stack.push({ offset: uint(table + 4 * i), x, y, z })

    const base = vertices.length / 8
    const count = uint(p + 12)
    const mode = uint(p + 24)
    const length = uint(p + 28)
    if (base + count > buffer.byteLength / 32 || triangles.length + length > buffer.byteLength / 2) {
      throw new Error('Invalid S3O mesh size')
    }
    for (let i = 0, v = uint(p + 16); i < count; i++, v += 32) {
      // Some older BAR meshes have NaN normals at degenerate triangles.
      const nx = float(v + 12), ny = float(v + 16), nz = float(v + 20)
      repairNormals ||= !Number.isFinite(nx + ny + nz)
      vertices.push(x + float(v), y + float(v + 4), z + float(v + 8), nx, ny, nz, float(v + 24), float(v + 28))
    }
    const start = uint(p + 32)
    const index = (i: number) => {
      const n = uint(start + 4 * i)
      if (n >= count) throw new Error('Invalid S3O vertex index')
      return base + n
    }
    // Triangle lists, restartable triangle strips, and older four-corner faces.
    if (mode === 0 && length % 3 === 0) {
      for (let i = 0; i < length; i++) triangles.push(index(i))
    } else if (mode === 1) {
      let first = 0
      for (let i = 0; i < length; i++) {
        if (uint(start + i * 4) === 0xffffffff) first = i + 1
        else if (i >= first + 2) {
          const odd = (i - first) % 2
          triangles.push(index(i - 2 + odd), index(i - 1 - odd), index(i))
        }
      }
    } else if (mode === 2 && length % 4 === 0) {
      for (let i = 0; i < length; i += 4) {
        triangles.push(index(i), index(i + 1), index(i + 2), index(i), index(i + 2), index(i + 3))
      }
    } else throw new Error('Unsupported S3O primitive')
  }

  if (!triangles.length) throw new Error('Invalid S3O geometry')
  const geometry = new BufferGeometry()
  const attributes = new InterleavedBuffer(new Float32Array(vertices), 8)
  geometry.setAttribute('position', new InterleavedBufferAttribute(attributes, 3, 0))
  geometry.setAttribute('normal', new InterleavedBufferAttribute(attributes, 3, 3))
  geometry.setAttribute('uv', new InterleavedBufferAttribute(attributes, 2, 6))
  geometry.setIndex(triangles)
  if (repairNormals) geometry.computeVertexNormals()
  if (!attributes.array.every(Number.isFinite)) throw new Error('Invalid S3O vertex')
  return geometry
}
