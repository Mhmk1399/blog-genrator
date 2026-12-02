function list(value: string | undefined, fallback: string[]) {
  return value?.split(",").map((item) => item.trim()).filter(Boolean) || fallback;
}

export function supportedModels() {
  return {
    text: list(process.env.SUPPORTED_TEXT_MODELS, ["local-editorial-v1"]),
    image: list(process.env.SUPPORTED_IMAGE_MODELS, ["local-svg-v1"]),
  };
}

export function assertSupportedModels(textModel: string, imageModel: string) {
  const supported = supportedModels();
  if (!supported.text.includes(textModel)) throw new Error("Unsupported text model");
  if (!supported.image.includes(imageModel)) throw new Error("Unsupported image model");
}
