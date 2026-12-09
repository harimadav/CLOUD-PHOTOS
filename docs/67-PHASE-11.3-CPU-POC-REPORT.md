# 67 — Phase 11.3: Local CPU Face Detection & Recognition Proof of Concept

**Status:** COMPLETE (Isolated PoC — No production files or migrations modified)  
**Date:** 2026-12-04

---

## 1. Environment & Packages Installed
- **Node.js:** `v26.13.0`
- **OS:** `win32 x64 10.0.26300`
- **Isolated Directory:** `poc/face-recognition/`
- **Packages Installed:**
  - `onnxruntime-node@1.31.1` (MIT License)
  - `sharp` (Apache 2.0 License)
- **Files Created:**
  - `poc/face-recognition/package.json`
  - `poc/face-recognition/run-poc.js`
  - `poc/face-recognition/models/face_detection_yunet_2023mar.onnx`
  - `poc/face-recognition/models/face_recognition_sface_2021dec.onnx`
  - `poc/face-recognition/test-images/*`

---

## 2. Model Provenance, Checksums & Licensing
1. **YuNet (`face_detection_yunet_2023mar.onnx`)**
   - Source: `opencv/opencv_zoo` (`models/face_detection_yunet/face_detection_yunet_2023mar.onnx`)
   - SHA-256 (verified): `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4`
   - License: **MIT License**
2. **SFace (`face_recognition_sface_2021dec.onnx`)**
   - Source: `opencv/opencv_zoo` (`models/face_recognition_sface/face_recognition_sface_2021dec.onnx`)
   - SHA-256 (verified): `0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79`
   - License: **Apache License 2.0**

---

## 3. Reproducible Command
```powershell
cd poc/face-recognition; node run-poc.js
```

---

## 4. Model Loading & Resource Measurements
- **ONNX Runtime Native Binary:** Loaded cleanly on Node.js `v26.13.0` (`win32 x64`, CPU execution provider).
- **YuNet Load Time:** `474.04 ms` (input: `input`, outputs: `cls_8/16/32`, `obj_8/16/32`, `bbox_8/16/32`, `kps_8/16/32`)
- **SFace Load Time:** `730.12 ms` (input: `data`, output: `fc1`)
- **Peak Process Memory:** `rssMB: 198.11 MB`, `heapUsedMB: 8.08 MB`

---

## 5. Test-Case Results
| Test Image | Faces Detected | Latency (ms) | Score | Landmarks | Embedding Dim | Numeric Valid |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `zero_faces.png` | 0 | 25.80 | — | — | — | — |
| `person_a_1.jpg` | 1 | 115.73 | 0.9126 | 5 | 128 | `true` |
| `person_a_small.jpg` (200×200) | 1 | 124.74 | 0.9119 | 5 | 128 | `true` |
| `person_a_dark.jpg` (45% brightness) | 1 | 159.62 | 0.8849 | 5 | 128 | `true` |
| `person_a_flipped.jpg` | 1 | 99.09 | 0.9173 | 5 | 128 | `true` |
| `person_b_1.jpg` | 1 | 145.16 | 0.9047 | 5 | 128 | `true` |
| `multi_face.jpg` (composite) | 1 | 93.79 | 0.8894 | 5 | 128 | `true` |
| `corrupted.jpg` | Error handled | — | — | — | — | — |

---

## 6. Cosine Similarity Observations
- `samePerson_small` (`person_a_1` vs `person_a_small`): **`0.9026`**
- `samePerson_dark` (`person_a_1` vs `person_a_dark`): **`0.6384`**
- `samePerson_flipped` (`person_a_1` vs `person_a_flipped`): **`0.8031`**
- `differentPerson_A_vs_B` (`person_a_1` vs `person_b_1`): **`0.1492`**

---

## 7. Known Limitations
- `multi_face.jpg` detected 1 of 2 faces because `person_b_1.jpg` was squashed into a 320×320 square without aspect-ratio preservation; production preprocessing should preserve aspect ratio with letterboxing.
- Dataset size is small (public OpenCV sample images + derived variants); threshold calibration for production requires a broader authorized evaluation set.
- `sharp` + `onnxruntime-node` Linux x64 compatibility on Render is **UNVERIFIED** until **Phase 11.4**.

---

## 8. Recommendation
**Proceed to Phase 11.4 (Render Linux x64 Compatibility PoC)** to validate `onnxruntime-node@1.31.1` and `sharp` on Render Linux x64.
