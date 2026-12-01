# AWS deployment for the Legacy Bridge public demo

Two options are described below. Both run the container built from `Dockerfile` at the repo root with
`BRIDGE_PUBLIC_DEMO=1` active (set via the `--public-demo` flag in the `CMD`).

> **Note:** The live demo URL will be added to `README.md`, `docs/write-up.md` and
> `docs/submission/devpost.md` after deployment.

---

## Option A – Lightsail Containers (recommended)

**Estimated cost:** ~$7 / month (nano, 0.25 vCPU, 512 MB RAM). Within the AWS Free Tier for new accounts
(first three months free for one nano service).

### Prerequisites

- AWS CLI ≥ 2.x, authenticated (`aws configure`)
- Docker Desktop running locally
- An AWS region that supports Lightsail Containers (e.g. `eu-central-1`, `us-east-1`)

### Steps

#### 1 — Build the image

```bash
docker build -t legacy-bridge-demo .
```

#### 2 — Create an ECR repository and push

```bash
AWS_ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
AWS_REGION=eu-central-1
REPO_NAME=legacy-bridge-demo

aws ecr create-repository \
  --repository-name "$REPO_NAME" \
  --region "$AWS_REGION"

aws ecr get-login-password --region "$AWS_REGION" \
  | docker login --username AWS \
      --password-stdin "${AWS_ACCOUNT}.dkr.ecr.${AWS_REGION}.amazonaws.com"

docker tag legacy-bridge-demo \
  "${AWS_ACCOUNT}.dkr.ecr.${AWS_REGION}.amazonaws.com/${REPO_NAME}:latest"

docker push \
  "${AWS_ACCOUNT}.dkr.ecr.${AWS_REGION}.amazonaws.com/${REPO_NAME}:latest"
```

#### 3 — Create the Lightsail container service

```bash
SERVICE_NAME=legacy-bridge-demo
POWER=nano   # nano = 0.25 vCPU, 512 MB

aws lightsail create-container-service \
  --service-name "$SERVICE_NAME" \
  --power "$POWER" \
  --scale 1 \
  --region "$AWS_REGION"

# Wait until the service is ACTIVE (~ 2 min):
aws lightsail get-container-services \
  --service-name "$SERVICE_NAME" \
  --region "$AWS_REGION" \
  --query 'containerServices[0].state'
```

#### 4 — Deploy the container

```bash
IMAGE_URI="${AWS_ACCOUNT}.dkr.ecr.${AWS_REGION}.amazonaws.com/${REPO_NAME}:latest"

aws lightsail create-container-service-deployment \
  --service-name "$SERVICE_NAME" \
  --region "$AWS_REGION" \
  --containers "{
    \"app\": {
      \"image\": \"${IMAGE_URI}\",
      \"ports\": {\"4710\": \"HTTP\"},
      \"environment\": {
        \"BRIDGE_PUBLIC_DEMO\": \"1\",
        \"PORT\": \"4710\"
      }
    }
  }" \
  --public-endpoint "{
    \"containerName\": \"app\",
    \"containerPort\": 4710,
    \"healthCheck\": {
      \"path\": \"/healthz\",
      \"intervalSeconds\": 30,
      \"timeoutSeconds\": 5,
      \"healthyThreshold\": 2,
      \"unhealthyThreshold\": 3
    }
  }"
```

#### 5 — Get the public URL

```bash
aws lightsail get-container-services \
  --service-name "$SERVICE_NAME" \
  --region "$AWS_REGION" \
  --query 'containerServices[0].url' \
  --output text
```

The URL looks like `https://legacy-bridge-demo.<random>.us-east-1.cs.amazonlightsail.com/`.

### Teardown (after 2027-01-29)

```bash
# Delete the container service (stops billing immediately):
aws lightsail delete-container-service \
  --service-name "$SERVICE_NAME" \
  --region "$AWS_REGION"

# Delete the ECR image and repository:
aws ecr batch-delete-image \
  --repository-name "$REPO_NAME" \
  --region "$AWS_REGION" \
  --image-ids imageTag=latest

aws ecr delete-repository \
  --repository-name "$REPO_NAME" \
  --region "$AWS_REGION"
```

---

## Option B – App Runner

**Estimated cost:** ~$15–25 / month (1 vCPU, 2 GB, auto-scaling to zero possible).

App Runner pulls directly from ECR and handles TLS, scaling and rolling deploys automatically. Follow the
[AWS App Runner ECR deployment guide](https://docs.aws.amazon.com/apprunner/latest/dg/service-source-image.html):

1. Push the image to ECR (same `docker build / docker push` steps as Option A).
2. In the AWS console → App Runner → Create service → Container registry → ECR.
3. Set the port to `4710`, add the environment variable `BRIDGE_PUBLIC_DEMO=1`.
4. Configure the health check to `GET /healthz`.
5. Deploy.

App Runner is simpler to operate but costs roughly twice as much as a Lightsail nano for always-on traffic.
Use it if you want automatic scale-to-zero for a demo that gets only occasional traffic, or if you need a
custom domain with an AWS-managed certificate without extra configuration.

---

## Convenience script

See [`lightsail-deploy.sh`](lightsail-deploy.sh) for a commented shell script that runs steps 1–4 of Option A.
Run `chmod +x deploy/aws/lightsail-deploy.sh` to make it executable before use.
