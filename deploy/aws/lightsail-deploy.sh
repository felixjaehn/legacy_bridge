#!/usr/bin/env bash
# lightsail-deploy.sh — build, push to ECR and deploy to Lightsail Containers.
#
# Prerequisites:
#   - AWS CLI >= 2.x, authenticated (run `aws configure` first)
#   - Docker Desktop running
#   - chmod +x deploy/aws/lightsail-deploy.sh
#
# Usage (from the repo root):
#   ./deploy/aws/lightsail-deploy.sh
#
# After 2027-01-29, tear down with:
#   aws lightsail delete-container-service --service-name "$SERVICE_NAME" --region "$AWS_REGION"
#   aws ecr delete-repository --repository-name "$REPO_NAME" --region "$AWS_REGION" --force

set -euo pipefail

# ── Variables ────────────────────────────────────────────────────────────────
AWS_REGION="${AWS_REGION:-eu-central-1}"
REPO_NAME="${REPO_NAME:-legacy-bridge-demo}"
SERVICE_NAME="${SERVICE_NAME:-legacy-bridge-demo}"
POWER="${LIGHTSAIL_POWER:-nano}"   # nano = 0.25 vCPU / 512 MB, ~$7/mo
PORT=4710
# ─────────────────────────────────────────────────────────────────────────────

echo "==> Resolving AWS account ID..."
AWS_ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
ECR_HOST="${AWS_ACCOUNT}.dkr.ecr.${AWS_REGION}.amazonaws.com"
IMAGE_URI="${ECR_HOST}/${REPO_NAME}:latest"

echo "==> Building Docker image..."
# Run from repo root (two levels up from this script).
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
docker build -t "${REPO_NAME}" "${REPO_ROOT}"

echo "==> Ensuring ECR repository exists..."
aws ecr describe-repositories \
  --repository-names "${REPO_NAME}" \
  --region "${AWS_REGION}" > /dev/null 2>&1 \
  || aws ecr create-repository \
       --repository-name "${REPO_NAME}" \
       --region "${AWS_REGION}"

echo "==> Logging in to ECR..."
aws ecr get-login-password --region "${AWS_REGION}" \
  | docker login --username AWS --password-stdin "${ECR_HOST}"

echo "==> Tagging and pushing image..."
docker tag "${REPO_NAME}" "${IMAGE_URI}"
docker push "${IMAGE_URI}"

echo "==> Ensuring Lightsail container service exists..."
aws lightsail get-container-services \
  --service-name "${SERVICE_NAME}" \
  --region "${AWS_REGION}" > /dev/null 2>&1 \
  || aws lightsail create-container-service \
       --service-name "${SERVICE_NAME}" \
       --power "${POWER}" \
       --scale 1 \
       --region "${AWS_REGION}"

echo "==> Waiting for service to be ACTIVE (this can take up to 2 minutes)..."
for _ in $(seq 1 24); do
  STATE=$(aws lightsail get-container-services \
    --service-name "${SERVICE_NAME}" \
    --region "${AWS_REGION}" \
    --query 'containerServices[0].state' \
    --output text)
  echo "    state: ${STATE}"
  [[ "${STATE}" == "ACTIVE" || "${STATE}" == "RUNNING" ]] && break
  sleep 5
done

echo "==> Deploying container..."
aws lightsail create-container-service-deployment \
  --service-name "${SERVICE_NAME}" \
  --region "${AWS_REGION}" \
  --containers "{
    \"app\": {
      \"image\": \"${IMAGE_URI}\",
      \"ports\": {\"${PORT}\": \"HTTP\"},
      \"environment\": {
        \"BRIDGE_PUBLIC_DEMO\": \"1\",
        \"PORT\": \"${PORT}\"
      }
    }
  }" \
  --public-endpoint "{
    \"containerName\": \"app\",
    \"containerPort\": ${PORT},
    \"healthCheck\": {
      \"path\": \"/healthz\",
      \"intervalSeconds\": 30,
      \"timeoutSeconds\": 5,
      \"healthyThreshold\": 2,
      \"unhealthyThreshold\": 3
    }
  }"

echo "==> Deployment submitted. Fetching public URL..."
URL=$(aws lightsail get-container-services \
  --service-name "${SERVICE_NAME}" \
  --region "${AWS_REGION}" \
  --query 'containerServices[0].url' \
  --output text)

echo ""
echo "✓ Service URL: ${URL}"
echo "  Add this URL to README.md, docs/write-up.md and docs/submission/devpost.md."
