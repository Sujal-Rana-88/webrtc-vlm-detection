#!/usr/bin/env bash
set -euo pipefail

mkdir -p web/public/models server/models

echo "[models] Downloading SSD-MobileNet v1 ONNX (COCO) ..."
curl -L -o web/public/models/ssd_mobilenet_v1_10.onnx \  https://github.com/onnx/models/raw/main/vision/object_detection_segmentation/ssd-mobilenetv1/model/ssd_mobilenet_v1_10.onnx

cp web/public/models/ssd_mobilenet_v1_10.onnx server/models/ssd_mobilenet_v1_10.onnx

echo "[models] Done."
