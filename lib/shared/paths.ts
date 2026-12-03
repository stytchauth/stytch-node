const MAX_DECODE_LAYERS = 5;

function percentDecode(value: string): string {
  return value.replace(/%([0-9a-fA-F]{2})/g, (_, hex: string) =>
    String.fromCharCode(parseInt(hex, 16))
  );
}

function isUnsafeSegment(segment: string): boolean {
  let layer = segment;
  for (let i = 0; i <= MAX_DECODE_LAYERS; i++) {
    if (layer === "." || layer === ".." || /[/\\?#]/.test(layer)) {
      return true;
    }
    const decoded = percentDecode(layer);
    if (decoded === layer) {
      return false;
    }
    layer = decoded;
  }
  return true;
}

export function validatePath(path: string): void {
  if (/[\\?#]/.test(path) || path.split("/").some(isUnsafeSegment)) {
    throw new TypeError(`Invalid request path: ${JSON.stringify(path)}`);
  }
}
