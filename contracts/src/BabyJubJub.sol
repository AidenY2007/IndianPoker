// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Minimal BabyJubJub (twisted Edwards) arithmetic over the BN254 scalar field.
/// Only point addition is needed on-chain: aggregating public keys and subtracting
/// decryption shares (c1 - sum d_k). Scalar multiplication happens inside the circuits.
library BabyJubJub {
    uint256 internal constant Q = 21888242871839275222246405745257275088548364400416034343698204186575808495617;
    uint256 internal constant A = 168700;
    uint256 internal constant D = 168696;

    uint256 internal constant GX = 5299619240641551281634865583518297030282874472190772894086521144482721001553;
    uint256 internal constant GY = 16950150798460657717958625567821834550301663161624707787222815936182638968203;

    function add(uint256 x1, uint256 y1, uint256 x2, uint256 y2) internal view returns (uint256 x3, uint256 y3) {
        if (x1 == 0 && y1 == 1) return (x2, y2);
        if (x2 == 0 && y2 == 1) return (x1, y1);
        uint256 x1x2 = mulmod(x1, x2, Q);
        uint256 y1y2 = mulmod(y1, y2, Q);
        uint256 t = mulmod(D, mulmod(x1x2, y1y2, Q), Q);
        uint256 xNum = addmod(mulmod(x1, y2, Q), mulmod(y1, x2, Q), Q);
        uint256 yNum = addmod(y1y2, Q - mulmod(A, x1x2, Q), Q);
        x3 = mulmod(xNum, inv(addmod(1, t, Q)), Q);
        y3 = mulmod(yNum, inv(addmod(1, Q - t, Q)), Q);
    }

    function neg(uint256 x, uint256 y) internal pure returns (uint256, uint256) {
        return (x == 0 ? 0 : Q - x, y);
    }

    function sub(uint256 x1, uint256 y1, uint256 x2, uint256 y2) internal view returns (uint256, uint256) {
        (uint256 nx, uint256 ny) = neg(x2, y2);
        return add(x1, y1, nx, ny);
    }

    function onCurve(uint256 x, uint256 y) internal pure returns (bool) {
        if (x >= Q || y >= Q) return false;
        uint256 x2 = mulmod(x, x, Q);
        uint256 y2 = mulmod(y, y, Q);
        return addmod(mulmod(A, x2, Q), y2, Q) == addmod(1, mulmod(D, mulmod(x2, y2, Q), Q), Q);
    }

    /// @dev Modular inverse via the modexp precompile (Fermat).
    function inv(uint256 a) internal view returns (uint256 r) {
        bool ok;
        assembly ("memory-safe") {
            let p := mload(0x40)
            mstore(p, 0x20)
            mstore(add(p, 0x20), 0x20)
            mstore(add(p, 0x40), 0x20)
            mstore(add(p, 0x60), a)
            mstore(add(p, 0x80), sub(Q, 2))
            mstore(add(p, 0xa0), Q)
            ok := staticcall(gas(), 0x05, p, 0xc0, p, 0x20)
            r := mload(p)
        }
        require(ok, "modexp");
    }
}
