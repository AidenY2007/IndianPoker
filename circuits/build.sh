#!/usr/bin/env bash
# Compiles the circuits, runs a Groth16 phase-2 setup on top of the public PSE
# perpetual powers-of-tau (2^18), and exports verification keys, Solidity
# verifiers and browser artifacts.
#
# NOTE: the phase-2 contribution below is a single local contribution. That is
# fine for a testnet; for real money you would run a multi-party ceremony.
set -euo pipefail
cd "$(dirname "$0")/.."

PTAU=circuits/ptau/ppot_18.ptau
OUT=circuits/build
WEB=web/public/circuits
SOL=contracts/src/verifiers
mkdir -p "$OUT" "$WEB" "$SOL"

if [ ! -f "$PTAU" ]; then
  echo "Downloading PSE powers of tau (2^18, ~300MB)..."
  mkdir -p circuits/ptau
  curl -sSL -o "$PTAU" https://pse-trusted-setup-ppot.s3.eu-central-1.amazonaws.com/pot28_0080/ppot_0080_18.ptau
fi

CIRCUITS="${@:-reveal share shuffle}"
for c in $CIRCUITS; do
  echo "== $c: compile"
  npx circom2 "circuits/src/$c.circom" --r1cs --wasm --sym -o "$OUT" | grep -E "non-linear|wires"
  echo "== $c: groth16 setup"
  npx snarkjs groth16 setup "$OUT/$c.r1cs" "$PTAU" "$OUT/${c}_0.zkey" > /dev/null
  echo "== $c: contribute"
  npx snarkjs zkey contribute "$OUT/${c}_0.zkey" "$OUT/$c.zkey" --name="indian-poker-dev" -e="$(head -c 64 /dev/urandom | base64)" > /dev/null
  rm "$OUT/${c}_0.zkey"
  npx snarkjs zkey export verificationkey "$OUT/$c.zkey" "$OUT/${c}_vkey.json"
  # Solidity verifier with a unique contract name
  Name="$(tr '[:lower:]' '[:upper:]' <<< "${c:0:1}")${c:1}"
  npx snarkjs zkey export solidityverifier "$OUT/$c.zkey" "$OUT/${c}_verifier.sol"
  sed -e "s/contract Groth16Verifier/contract ${Name}Verifier/" "$OUT/${c}_verifier.sol" > "$SOL/${Name}Verifier.sol"
  # browser artifacts
  cp "$OUT/${c}_js/$c.wasm" "$WEB/$c.wasm"
  cp "$OUT/$c.zkey" "$WEB/$c.zkey"
  cp "$OUT/${c}_vkey.json" "$WEB/${c}_vkey.json"
  echo "== $c: done"
done
