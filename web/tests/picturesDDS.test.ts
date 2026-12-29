import { describe, expect, it } from 'vitest';
import { decodeDDS } from '../src/atlas/picturesDDS.js';

function dds(format: string, payload: number[], width = 4, height = 4) {
  const buffer = new ArrayBuffer(128 + payload.length);
  const view = new DataView(buffer);
  const word = (offset: number, value: number) => view.setUint32(offset, value, true);
  word(0, 0x20534444);
  word(4, 124);
  word(12, height);
  word(16, width);
  word(76, 32);
  if (format.startsWith('DXT')) {
    word(80, 4);
    new Uint8Array(buffer, 84, 4).set(new TextEncoder().encode(format));
  } else {
    word(80, format === 'BGRA' ? 65 : 64);
    word(88, format.length * 8);
    word(92, 0xff0000);
    word(96, 0xff00);
    word(100, 0xff);
    if (format === 'BGRA') word(104, 0xff000000);
  }
  new Uint8Array(buffer, 128).set(payload);
  return buffer;
}

describe('Atlas DDS top mip decoder', () => {
  it('reads BGR and BGRA pictures and ignores additional mip levels', () => {
    expect([...decodeDDS(dds('BGR', [1, 2, 3], 1, 1)).data]).toEqual([3, 2, 1, 255]);
    expect([...decodeDDS(dds('BGRA', [1, 2, 3, 4, 5], 1, 1)).data]).toEqual([3, 2, 1, 4]);
  });

  it('clips DXT1 blocks at picture edges and supports a transparent color', () => {
    const block = [0, 0, 255, 255, 0xe4, 0, 0, 0];
    const { data } = decodeDDS(dds('DXT1', [...block, ...block], 5, 1));
    expect([...data]).toEqual([0, 0, 0, 255, 255, 255, 255, 255, 127, 127, 127, 255, 0, 0, 0, 0, 0, 0, 0, 255]);
  });

  it('uses explicit DXT3 alpha and DXT5 packed three-bit alpha selectors', () => {
    const red = [0, 248, 0, 0, 0, 0, 0, 0];
    const explicit = dds('DXT3', [0x3f, 0, 0, 0, 0, 0, 0, 0, ...red], 2, 1);
    expect([...decodeDDS(explicit).data]).toEqual([255, 0, 0, 255, 255, 0, 0, 51]);
    // The first eight selectors are 0 through 7 in little-endian order.
    const packed = dds('DXT5', [10, 210, 0x88, 0xc6, 0xfa, 0, 0, 0, ...red]);
    const alpha = decodeDDS(packed).data.filter((_, i) => i % 4 === 3);
    expect([...alpha.slice(0, 8)]).toEqual([10, 210, 50, 90, 130, 170, 0, 255]);
  });

  it('rejects bad headers, unreasonable dimensions and truncated data', () => {
    expect(() => decodeDDS(new ArrayBuffer(128))).toThrow('header');
    expect(() => decodeDDS(dds('BGR', [], 50000))).toThrow('dimensions');
    expect(() => decodeDDS(dds('BGRA', []))).toThrow('pixels');
    expect(() => decodeDDS(dds('DXT5', []))).toThrow('blocks');
  });
});
