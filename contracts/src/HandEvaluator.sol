// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice 7-card Texas Hold'em evaluator. Mirrors sdk/src/evaluator.ts exactly.
/// Card c in 0..51: rank = c % 13 (0 = "2" ... 12 = "A"), suit = c / 13.
/// score = category * 16^5 + r1*16^4 + r2*16^3 + r3*16^2 + r4*16 + r5
/// categories: 0 high, 1 pair, 2 two pair, 3 trips, 4 straight, 5 flush, 6 full house, 7 quads, 8 straight flush
library HandEvaluator {
    function _pack(uint256 cat, uint256[5] memory r, uint256 len) private pure returns (uint256 s) {
        s = cat;
        for (uint256 i = 0; i < 5; i++) {
            s = s * 16 + (i < len ? r[i] : 0);
        }
    }

    function _straightTop(uint256 mask) private pure returns (int256) {
        for (uint256 top = 12; top >= 4; top--) {
            uint256 need = uint256(0x1f) << (top - 4);
            if (mask & need == need) return int256(top);
        }
        uint256 wheel = (1 << 12) | 0xf;
        return mask & wheel == wheel ? int256(3) : int256(-1);
    }

    function evaluate(uint8[7] memory cards) internal pure returns (uint256) {
        uint256[13] memory counts;
        uint256[4] memory suitCounts;
        uint256[4] memory suitMask;
        uint256 rankMask;
        for (uint256 i = 0; i < 7; i++) {
            uint256 r = cards[i] % 13;
            uint256 s = cards[i] / 13;
            counts[r]++;
            suitCounts[s]++;
            suitMask[s] |= 1 << r;
            rankMask |= 1 << r;
        }

        int256 flushSuit = -1;
        for (uint256 s = 0; s < 4; s++) if (suitCounts[s] >= 5) flushSuit = int256(s);

        uint256[5] memory out;
        if (flushSuit >= 0) {
            int256 sf = _straightTop(suitMask[uint256(flushSuit)]);
            if (sf >= 0) {
                out[0] = uint256(sf);
                return _pack(8, out, 1);
            }
        }

        int256 quad = -1;
        int256 trip1 = -1;
        int256 trip2 = -1;
        int256 pair1 = -1;
        int256 pair2 = -1;
        for (int256 r = 12; r >= 0; r--) {
            uint256 c = counts[uint256(r)];
            if (c == 4 && quad < 0) quad = r;
            else if (c == 3) {
                if (trip1 < 0) trip1 = r;
                else if (trip2 < 0) trip2 = r;
            } else if (c == 2) {
                if (pair1 < 0) pair1 = r;
                else if (pair2 < 0) pair2 = r;
            }
        }

        if (quad >= 0) {
            out[0] = uint256(quad);
            uint256 n = _kickers(counts, out, 1, quad, -1, 1);
            return _pack(7, out, n);
        }
        if (trip1 >= 0 && (trip2 >= 0 || pair1 >= 0)) {
            out[0] = uint256(trip1);
            out[1] = uint256(trip2 > pair1 ? trip2 : pair1);
            return _pack(6, out, 2);
        }
        if (flushSuit >= 0) {
            uint256 m = suitMask[uint256(flushSuit)];
            uint256 n;
            for (int256 x = 12; x >= 0 && n < 5; x--) {
                if (m & (1 << uint256(x)) != 0) out[n++] = uint256(x);
            }
            return _pack(5, out, 5);
        }
        int256 st = _straightTop(rankMask);
        if (st >= 0) {
            out[0] = uint256(st);
            return _pack(4, out, 1);
        }
        if (trip1 >= 0) {
            out[0] = uint256(trip1);
            uint256 n = _kickers(counts, out, 1, trip1, -1, 2);
            return _pack(3, out, n);
        }
        if (pair1 >= 0 && pair2 >= 0) {
            out[0] = uint256(pair1);
            out[1] = uint256(pair2);
            uint256 n = _kickers(counts, out, 2, pair1, pair2, 1);
            return _pack(2, out, n);
        }
        if (pair1 >= 0) {
            out[0] = uint256(pair1);
            uint256 n = _kickers(counts, out, 1, pair1, -1, 3);
            return _pack(1, out, n);
        }
        uint256 hn = _kickers(counts, out, 0, -1, -1, 5);
        return _pack(0, out, hn);
    }

    /// @dev Appends up to k highest ranks present (excluding ex1/ex2) into out starting at `start`.
    function _kickers(uint256[13] memory counts, uint256[5] memory out, uint256 start, int256 ex1, int256 ex2, uint256 k)
        private
        pure
        returns (uint256 n)
    {
        n = start;
        uint256 added;
        for (int256 r = 12; r >= 0 && added < k; r--) {
            if (counts[uint256(r)] > 0 && r != ex1 && r != ex2) {
                out[n++] = uint256(r);
                added++;
            }
        }
    }
}
