"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.validatePath = validatePath;
const MAX_DECODE_LAYERS = 5;
function percentDecode(value) {
  return value.replace(/%([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}
function isUnsafeSegment(segment) {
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
function validatePath(path) {
  if (/[\\?#]/.test(path) || path.split("/").some(isUnsafeSegment)) {
    throw new TypeError(`Invalid request path: ${JSON.stringify(path)}`);
  }
}