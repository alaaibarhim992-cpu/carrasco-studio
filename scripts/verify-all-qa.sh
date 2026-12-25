#!/usr/bin/env bash
set -euo pipefail

# CARRASCO STUDIO — Unified One-Command QA & Regression Suite
# Runs: production build, tsc --noEmit, eslint, all unit tests, Phase 5 QA checks,
# and all 7 end-to-end browser regression suites cleanly in sequence.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${ROOT_DIR}"

echo "============================================================"
echo "CARRASCO STUDIO — FULL QA & REGRESSION SUITE"
echo "============================================================"

echo "[1/5] Building production bundle..."
npm run build

echo "[2/5] Running TypeScript & ESLint..."
npx tsc --noEmit
npx eslint src

echo "[3/5] Running all Node unit test suites..."
UNIT_COUNT=0
for test_file in $(find src -name "*.test.ts" | sort); do
  echo "  -> ${test_file}"
  npx --yes tsx --test "${test_file}"
  UNIT_COUNT=$((UNIT_COUNT + 1))
done
echo "All ${UNIT_COUNT} unit test files passed."

echo "[4/5] Running Phase 5 QA checks..."
npx --no-install playwright-cli kill-all >/dev/null 2>&1 || true
bash scripts/verify-phase5-qa.sh

echo "[5/5] Running all 7 end-to-end browser regression suites..."
REGRESSION_SCRIPTS=(
  "scripts/verify-hooks-and-screens-regression.sh"
  "scripts/verify-audio-clip-echo-regression.sh"
  "scripts/verify-audio-persistence-regression.sh"
  "scripts/verify-ai-beatmaker-regression.sh"
  "scripts/verify-sound-library-regression.sh"
  "scripts/verify-screen-switch-regression.sh"
  "scripts/verify-tempo-detection-regression.sh"
)

for reg in "${REGRESSION_SCRIPTS[@]}"; do
  npx --no-install playwright-cli kill-all >/dev/null 2>&1 || true
  sleep 0.5
  echo "  -> Running ${reg}..."
  bash "${reg}"
done

npx --no-install playwright-cli kill-all >/dev/null 2>&1 || true
echo "============================================================"
echo "ALL QA CHECKS & ${#REGRESSION_SCRIPTS[@]} REGRESSION SUITES PASSED!"
echo "============================================================"
