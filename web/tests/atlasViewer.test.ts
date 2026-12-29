import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { CUSTOM_FACTIONS } from '@within-reason/shared'
import { readS3O } from '../src/atlas/viewerS3O.js'

// A translated root with one child mesh, four corners and one quad.
function model() {
  const buffer = new ArrayBuffer(304)
  const data = new DataView(buffer)
  const int = (offset: number, n: number) => data.setUint32(offset, n, true)
  const float = (offset: number, n: number) => data.setFloat32(offset, n, true)
  new Uint8Array(buffer).set(new TextEncoder().encode('Spring unit\0'))
  int(36, 52)
  int(52 + 4, 1)
  int(52 + 8, 104)
  float(52 + 40, 9)
  int(104, 108)
  int(108 + 12, 4)
  int(108 + 16, 160)
  int(108 + 24, 2)
  int(108 + 28, 4)
  int(108 + 32, 288)
  float(108 + 44, 3)
  for (let i = 0; i < 4; i++) {
    const v = 160 + 32 * i
    float(v, i === 1 || i === 2 ? 1 : 0)
    float(v + 4, i >= 2 ? 1 : 0)
    float(v + 20, 1)
    float(v + 24, i / 4)
    int(288 + i * 4, i)
  }
  return { buffer, int, float }
}

it('renders the actual custom commander meshes as indexed geometry with finite bounds', () => {
  for (const { commander: id } of CUSTOM_FACTIONS) {
    const path = new URL(`../../mutators/units/${id}/objects3d/${id}.s3o`, import.meta.url)
    const mesh = readS3O(new Uint8Array(readFileSync(path)).buffer)
    mesh.computeBoundingSphere()
    expect(mesh.boundingSphere?.radius).toBeGreaterThan(0)
    expect(mesh.index!.count).toBeGreaterThan(100)
    expect(mesh.getAttribute('normal').count).toBe(mesh.getAttribute('position').count)
    mesh.dispose()
  }
})

it('resolves nested offsets, triangulates quads and repairs stock NaN normals without losing UVs', () => {
  const { buffer, float } = model()
  float(160 + 20, NaN)
  const mesh = readS3O(buffer)
  expect(Array.from(mesh.index!.array)).toEqual([0, 1, 2, 0, 2, 3])
  expect(mesh.getAttribute('position').getX(1)).toBe(10)
  expect(mesh.getAttribute('position').getY(2)).toBe(4)
  expect(mesh.getAttribute('uv').getX(3)).toBe(0.75)
  expect(mesh.getAttribute('normal').getZ(0)).toBe(1)
  mesh.dispose()
})

it('rejects malformed or cyclic model data before GPU upload', () => {
  const { buffer, int } = model()
  expect(() => readS3O(buffer.slice(0, 144))).toThrow()
  int(288, 4)
  expect(() => readS3O(buffer)).toThrow(/index/)
  int(104, 52)
  expect(() => readS3O(buffer)).toThrow(/piece/)
})
