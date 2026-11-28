declare module "heic-convert" {
  const convert: (options: { buffer: Buffer | ArrayBufferLike; format: "JPEG" | "PNG"; quality?: number }) => Promise<ArrayBuffer>;
  export default convert;
}
