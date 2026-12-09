import * as ort from 'onnxruntime-node';
import sharp from 'sharp';
import { getFaceModelSessions } from './faceModelManager.js';

const YUNET_INPUT_SIZE = 640;
const SFACE_INPUT_SIZE = 112;
export const MAX_FACES_PER_IMAGE = 20;

/**
 * Estimate 2D similarity transform (rotation + uniform scale + translation)
 * mapping srcPts -> dstPts: x' = a*x - b*y + tx, y' = b*x + a*y + ty.
 */
export function estimateSimilarityTransform(srcPts, dstPts) {
  const n = srcPts.length;
  let sx = 0;
  let sy = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i += 1) {
    sx += srcPts[i][0];
    sy += srcPts[i][1];
    dx += dstPts[i][0];
    dy += dstPts[i][1];
  }
  const msx = sx / n;
  const msy = sy / n;
  const mdx = dx / n;
  const mdy = dy / n;

  let numA = 0;
  let numB = 0;
  let den = 0;
  for (let i = 0; i < n; i += 1) {
    const ux = srcPts[i][0] - msx;
    const uy = srcPts[i][1] - msy;
    const vx = dstPts[i][0] - mdx;
    const vy = dstPts[i][1] - mdy;
    numA += ux * vx + uy * vy;
    numB += ux * vy - uy * vx;
    den += ux * ux + uy * uy;
  }

  if (den < 1e-6) return null;
  const a = numA / den;
  const b = numB / den;
  const tx = mdx - (a * msx - b * msy);
  const ty = mdy - (b * msx + a * msy);
  return { a, b, tx, ty };
}

export function l2Normalize(vec) {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i += 1) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq) || 1;
  const out = new Array(vec.length);
  for (let i = 0; i < vec.length; i += 1) {
    out[i] = vec[i] / norm;
  }
  return out;
}

export function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
    throw new Error('Embeddings must have identical dimensions.');
  }
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
  }
  return dot;
}

function rgbBufferToBgrFloatTensor(rawBuffer, width, height) {
  const floatData = new Float32Array(3 * width * height);
  const planeSize = width * height;
  for (let i = 0; i < planeSize; i += 1) {
    floatData[i] = rawBuffer[i * 3 + 2];
    floatData[planeSize + i] = rawBuffer[i * 3 + 1];
    floatData[2 * planeSize + i] = rawBuffer[i * 3];
  }
  return new ort.Tensor('float32', floatData, [1, 3, height, width]);
}

export function isFaceSizeEligible(faceW, faceH, minPx = 24) {
  return Number.isFinite(faceW) && Number.isFinite(faceH) && faceW >= minPx && faceH >= minPx;
}

function decodeYunetOutputs(outputs, inputSize, scoreThreshold = 0.6, nmsThreshold = 0.3) {
  const strides = [8, 16, 32];
  const proposals = [];

  for (const stride of strides) {
    const cls = outputs[`cls_${stride}`].data;
    const obj = outputs[`obj_${stride}`].data;
    const bbox = outputs[`bbox_${stride}`].data;
    const kps = outputs[`kps_${stride}`].data;
    const grid = Math.floor(inputSize / stride);

    for (let r = 0; r < grid; r += 1) {
      for (let c = 0; c < grid; c += 1) {
        const idx = r * grid + c;
        const score = Math.sqrt(Math.max(0, cls[idx]) * Math.max(0, obj[idx]));
        if (score < scoreThreshold) continue;

        const cx = (c + bbox[idx * 4]) * stride;
        const cy = (r + bbox[idx * 4 + 1]) * stride;
        const w = Math.exp(bbox[idx * 4 + 2]) * stride;
        const h = Math.exp(bbox[idx * 4 + 3]) * stride;

        const landmarks = [];
        for (let k = 0; k < 5; k += 1) {
          landmarks.push({
            x: (c + kps[idx * 10 + k * 2]) * stride,
            y: (r + kps[idx * 10 + k * 2 + 1]) * stride,
          });
        }

        proposals.push({
          x1: cx - w / 2,
          y1: cy - h / 2,
          x2: cx + w / 2,
          y2: cy + h / 2,
          score,
          landmarks,
        });
      }
    }
  }

  proposals.sort((a, b) => b.score - a.score);
  const kept = [];
  for (const box of proposals) {
    let suppress = false;
    for (const k of kept) {
      const ix1 = Math.max(box.x1, k.x1);
      const iy1 = Math.max(box.y1, k.y1);
      const ix2 = Math.min(box.x2, k.x2);
      const iy2 = Math.min(box.y2, k.y2);
      const inter = Math.max(0, ix2 - ix1) * Math.max(0, iy2 - iy1);
      const areaA = (box.x2 - box.x1) * (box.y2 - box.y1);
      const areaB = (k.x2 - k.x1) * (k.y2 - k.y1);
      if (inter / (areaA + areaB - inter + 1e-6) > nmsThreshold) {
        suppress = true;
        break;
      }
    }
    if (!suppress) kept.push(box);
    if (kept.length >= MAX_FACES_PER_IMAGE) break;
  }
  return kept;
}

export async function detectAndEmbedFaces(imageBuffer, { modelsDir } = {}) {
  const { yunetSession, sfaceSession } = await getFaceModelSessions({ modelsDir });

  const origMeta = await sharp(imageBuffer).rotate().metadata();
  const origW = origMeta.width || YUNET_INPUT_SIZE;
  const origH = origMeta.height || YUNET_INPUT_SIZE;
  const scale = Math.min(YUNET_INPUT_SIZE / origW, YUNET_INPUT_SIZE / origH);
  const scaledW = origW * scale;
  const scaledH = origH * scale;
  const padX = (YUNET_INPUT_SIZE - scaledW) / 2;
  const padY = (YUNET_INPUT_SIZE - scaledH) / 2;

  const { data: raw640, info } = await sharp(imageBuffer)
    .rotate()
    .resize(YUNET_INPUT_SIZE, YUNET_INPUT_SIZE, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0 },
    })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const yunetInput = rgbBufferToBgrFloatTensor(raw640, info.width, info.height);
  const yunetOut = await yunetSession.run({ [yunetSession.inputNames[0]]: yunetInput });
  const detections = decodeYunetOutputs(yunetOut, YUNET_INPUT_SIZE);

  const faces = [];
  for (const det of detections) {
    const left = Math.max(0, Math.floor(det.x1));
    const top = Math.max(0, Math.floor(det.y1));
    const right = Math.min(YUNET_INPUT_SIZE, Math.ceil(det.x2));
    const bottom = Math.min(YUNET_INPUT_SIZE, Math.ceil(det.y2));
    const width = right - left;
    const height = bottom - top;
    if (width <= 1 || height <= 1) continue;

    // Reverse letterboxing so bbox is normalized [0.0, 1.0] in ORIGINAL image coordinates
    const origX1 = Math.max(0, Math.min(1, (det.x1 - padX) / scaledW));
    const origY1 = Math.max(0, Math.min(1, (det.y1 - padY) / scaledH));
    const origX2 = Math.max(0, Math.min(1, (det.x2 - padX) / scaledW));
    const origY2 = Math.max(0, Math.min(1, (det.y2 - padY) / scaledH));
    if (origX2 <= origX1 || origY2 <= origY1) continue;

    const origFaceW = (origX2 - origX1) * origW;
    const origFaceH = (origY2 - origY1) * origH;
    if (!isFaceSizeEligible(origFaceW, origFaceH)) continue;

    let cropPipeline = sharp(raw640, {
      raw: { width: YUNET_INPUT_SIZE, height: YUNET_INPUT_SIZE, channels: 3 },
    }).extract({ left, top, width, height });

    if (det.landmarks?.length >= 2) {
      const dx = det.landmarks[1].x - det.landmarks[0].x;
      const dy = det.landmarks[1].y - det.landmarks[0].y;
      const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (Number.isFinite(angleDeg) && Math.abs(angleDeg) > 2 && Math.abs(angleDeg) < 45) {
        cropPipeline = cropPipeline.rotate(-angleDeg, { background: { r: 0, g: 0, b: 0 } });
      }
    }

    const cropRaw = await cropPipeline
      .resize(SFACE_INPUT_SIZE, SFACE_INPUT_SIZE, { fit: 'cover' })
      .raw()
      .toBuffer();

    const sfaceInput = rgbBufferToBgrFloatTensor(cropRaw, SFACE_INPUT_SIZE, SFACE_INPUT_SIZE);
    const sfaceOut = await sfaceSession.run({ [sfaceSession.inputNames[0]]: sfaceInput });
    const rawVec = sfaceOut[sfaceSession.outputNames[0]].data;

    // Flip-invariant embedding: average with horizontally mirrored 112x112 crop
    const flopRaw = await sharp(cropRaw, {
      raw: { width: SFACE_INPUT_SIZE, height: SFACE_INPUT_SIZE, channels: 3 },
    })
      .flop()
      .raw()
      .toBuffer();
    const flopInput = rgbBufferToBgrFloatTensor(flopRaw, SFACE_INPUT_SIZE, SFACE_INPUT_SIZE);
    const flopOut = await sfaceSession.run({ [sfaceSession.inputNames[0]]: flopInput });
    const flopVec = flopOut[sfaceSession.outputNames[0]].data;

    const combined = new Float32Array(rawVec.length);
    for (let i = 0; i < rawVec.length; i += 1) {
      combined[i] = rawVec[i] + flopVec[i];
    }
    const embedding = l2Normalize(combined);

    if (embedding.length !== 128 || !embedding.every((v) => Number.isFinite(v))) {
      continue;
    }

    faces.push({
      bbox: {
        x1: Number(origX1.toFixed(6)),
        y1: Number(origY1.toFixed(6)),
        x2: Number(origX2.toFixed(6)),
        y2: Number(origY2.toFixed(6)),
      },
      confidence: Number(Math.min(1, Math.max(0, det.score)).toFixed(6)),
      embedding,
    });
  }

  return faces;
}
