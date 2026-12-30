/** The parts of a JPEG file in their order, enough for the check on the server. Not a drawing. */
export function jpeg({ width = 256, height = 256, mark = 1 } = {}): Buffer {
  const part = (marker: number, body: Buffer) => Buffer.concat([Buffer.from([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255]), body]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    part(0xe1, Buffer.from("Exif GPS 52.5200 13.4050 taken at home")),
    part(0xfe, Buffer.from("a comment")),
    part(0xdb, Buffer.alloc(65, 1)),
    part(0xc0, Buffer.from([8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0])),
    part(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
    Buffer.from([mark, 0xff, 0x00, 0x22, 0xff, 0xd0, 0x33]),
    Buffer.from([0xff, 0xd9]),
    Buffer.from("<script>behind the end</script>"),
  ]);
}
