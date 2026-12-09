import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as ort from 'onnxruntime-node';

export const FACE_MODEL_SPECS = {
  yunet: {
    filename: 'face_detection_yunet_2023mar.onnx',
    url: 'https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx',
    sha256: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4',
    license: 'MIT',
  },
  sface: {
    filename: 'face_recognition_sface_2021dec.onnx',
    url: 'https://github.com/opencv/opencv_zoo/raw/main/models/face_recognition_sface/face_recognition_sface_2021dec.onnx',
    sha256: '0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79',
    license: 'Apache-2.0',
  },
};

let cachedSessions = null;
let initPromise = null;

export function getModelsDirectory() {
  return process.env.FACE_MODELS_DIR || path.join(os.tmpdir(), 'cloud-photos-face-models');
}

export async function verifyFileSha256(filePath, expectedHex) {
  const buf = await fs.readFile(filePath);
  const actual = crypto.createHash('sha256').update(buf).digest('hex').toLowerCase();
  if (actual !== expectedHex.toLowerCase()) {
    throw new Error(`Model checksum mismatch for ${path.basename(filePath)}`);
  }
  return actual;
}

async function ensureModelFile(spec, modelsDir) {
  await fs.mkdir(modelsDir, { recursive: true });
  const filePath = path.join(modelsDir, spec.filename);

  let exists = false;
  try {
    await fs.access(filePath);
    exists = true;
  } catch {
    exists = false;
  }

  if (!exists) {
    const res = await fetch(spec.url);
    if (!res.ok) {
      throw new Error(`Failed to download ${spec.filename}: HTTP ${res.status}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    await fs.writeFile(filePath, buf);
  }

  await verifyFileSha256(filePath, spec.sha256);
  return filePath;
}

export async function getFaceModelSessions({ modelsDir = getModelsDirectory() } = {}) {
  if (cachedSessions) return cachedSessions;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const yunetPath = await ensureModelFile(FACE_MODEL_SPECS.yunet, modelsDir);
    const sfacePath = await ensureModelFile(FACE_MODEL_SPECS.sface, modelsDir);

    const [yunetSession, sfaceSession] = await Promise.all([
      ort.InferenceSession.create(yunetPath, { executionProviders: ['cpu'] }),
      ort.InferenceSession.create(sfacePath, { executionProviders: ['cpu'] }),
    ]);

    cachedSessions = { yunetSession, sfaceSession };
    return cachedSessions;
  })().finally(() => {
    initPromise = null;
  });

  return initPromise;
}

export function resetFaceModelSessionsForTest() {
  cachedSessions = null;
  initPromise = null;
}
