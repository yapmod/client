/** Read dimensions before invoking an image decoder. Reject truncated or unsupported headers. */
export function dimensions(bytes: Uint8Array, mime: string): readonly [number, number] {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (i: number) => data.getUint16(i);
  const u24 = (i: number) => data.getUint16(i, true) + (data.getUint8(i + 2) << 16);
  if (mime === 'image/png' && bytes.length >= 24 && data.getUint32(12) === 0x49484452)
    return [data.getUint32(16), data.getUint32(20)];
  if (mime === 'image/webp' && bytes.length >= 30) {
    switch (data.getUint32(12)) {
      case 0x56503858:
        return [1 + u24(24), 1 + u24(27)];
      case 0x5650384c: {
        if (bytes[20] !== 0x2f) break;
        const bits = data.getUint32(21, true);
        return [1 + (bits & 16383), 1 + ((bits >>> 14) & 16383)];
      }
      case 0x56503820:
        if (bytes[23] === 157 && bytes[24] === 1 && bytes[25] === 42)
          return [data.getUint16(26, true) & 16383, data.getUint16(28, true) & 16383];
    }
  }
  if (mime === 'image/jpeg') {
    let i = 2;
    while (i + 4 <= bytes.length && bytes[i] === 255) {
      while (i < bytes.length && bytes[i] === 255) i++;
      const marker = bytes[i++];
      if (marker === undefined || marker === 0xda || marker === 0xd9 || i + 2 > bytes.length) break;
      const length = u16(i);
      if (length < 2 || i + length > bytes.length) break;
      if (
        length >= 7 &&
        [192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker)
      )
        return [u16(i + 5), u16(i + 3)];
      i += length;
    }
  }
  throw new Error('Invalid image dimensions.');
}
