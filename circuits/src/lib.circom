pragma circom 2.1.6;

// Shared building blocks for Indian Poker circuits.
// ElGamal-on-BabyJubJub structure adapted from Manta Network's zkShuffle (MIT).

include "../../node_modules/circomlib/circuits/bitify.circom";
include "../../node_modules/circomlib/circuits/escalarmulfix.circom";
include "../../node_modules/circomlib/circuits/escalarmulany.circom";
include "../../node_modules/circomlib/circuits/babyjub.circom";
include "../../node_modules/circomlib/circuits/poseidon.circom";

// BabyJubJub Base8 generator (prime-order subgroup).
function BASE8() {
    return [
        5299619240641551281634865583518297030282874472190772894086521144482721001553,
        16950150798460657717958625567821834550301663161624707787222815936182638968203
    ];
}

// ---------------------------------------------------------------------------
// Fixed-base multiplication by G using a compile-time 4-bit window table.
// Each window's 16 table points are constants, so a lookup is a multilinear
// polynomial in the 4 bits: 11 product constraints, then free linear combos.
// ~17 constraints per window vs ~58 for circomlib's EscalarMulFix.
// ---------------------------------------------------------------------------
function bjjAdd(x1, y1, x2, y2) {
    var a = 168700;
    var d = 168696;
    var t = d * x1 * x2 * y1 * y2;
    return [(x1 * y2 + y1 * x2) / (1 + t), (y1 * y2 - a * x1 * x2) / (1 - t)];
}

// Möbius coefficients so that value(b) = sum_S coef[S] * prod_{i in S} b_i
// where S is a 4-bit mask, for the 16 values v[0..15].
function mobius16(v) {
    var c[16];
    for (var i = 0; i < 16; i++) c[i] = v[i];
    for (var k = 0; k < 4; k++) {
        for (var m = 0; m < 16; m++) {
            if (((m >> k) & 1) == 1) {
                c[m] = c[m] - c[m ^ (1 << k)];
            }
        }
    }
    return c;
}

template FixedMul(NBITS) {
    var NW = (NBITS + 3) \ 4;
    signal input bits[NBITS];
    signal output out[2];

    // compile-time table of j * 16^w * G
    var g[2] = BASE8();
    var bx = g[0];
    var by = g[1];

    signal b[NW][4];
    signal m2[NW][6];   // pairwise products
    signal m3[NW][4];   // triple products
    signal m4[NW];      // quadruple product
    signal px[NW];
    signal py[NW];
    component add[NW - 1];

    for (var w = 0; w < NW; w++) {
        var vx[16];
        var vy[16];
        vx[0] = 0; vy[0] = 1;
        for (var j = 1; j < 16; j++) {
            var r[2] = bjjAdd(vx[j-1], vy[j-1], bx, by);
            vx[j] = r[0]; vy[j] = r[1];
        }
        var cx[16] = mobius16(vx);
        var cy[16] = mobius16(vy);

        for (var k = 0; k < 4; k++) {
            if (4*w + k < NBITS) { b[w][k] <== bits[4*w + k]; } else { b[w][k] <== 0; }
        }
        // masks: 3=01+02, 5, 6, 9, 10, 12 ; 7, 11, 13, 14 ; 15
        m2[w][0] <== b[w][0] * b[w][1];  // 3
        m2[w][1] <== b[w][0] * b[w][2];  // 5
        m2[w][2] <== b[w][1] * b[w][2];  // 6
        m2[w][3] <== b[w][0] * b[w][3];  // 9
        m2[w][4] <== b[w][1] * b[w][3];  // 10
        m2[w][5] <== b[w][2] * b[w][3];  // 12
        m3[w][0] <== m2[w][0] * b[w][2]; // 7
        m3[w][1] <== m2[w][0] * b[w][3]; // 11
        m3[w][2] <== m2[w][1] * b[w][3]; // 13
        m3[w][3] <== m2[w][2] * b[w][3]; // 14
        m4[w]    <== m3[w][0] * b[w][3]; // 15

        px[w] <== cx[0] + cx[1]*b[w][0] + cx[2]*b[w][1] + cx[4]*b[w][2] + cx[8]*b[w][3]
                + cx[3]*m2[w][0] + cx[5]*m2[w][1] + cx[6]*m2[w][2] + cx[9]*m2[w][3] + cx[10]*m2[w][4] + cx[12]*m2[w][5]
                + cx[7]*m3[w][0] + cx[11]*m3[w][1] + cx[13]*m3[w][2] + cx[14]*m3[w][3] + cx[15]*m4[w];
        py[w] <== cy[0] + cy[1]*b[w][0] + cy[2]*b[w][1] + cy[4]*b[w][2] + cy[8]*b[w][3]
                + cy[3]*m2[w][0] + cy[5]*m2[w][1] + cy[6]*m2[w][2] + cy[9]*m2[w][3] + cy[10]*m2[w][4] + cy[12]*m2[w][5]
                + cy[7]*m3[w][0] + cy[11]*m3[w][1] + cy[13]*m3[w][2] + cy[14]*m3[w][3] + cy[15]*m4[w];

        if (w > 0) {
            add[w-1] = BabyAdd();
            if (w == 1) { add[w-1].x1 <== px[0]; add[w-1].y1 <== py[0]; }
            else { add[w-1].x1 <== add[w-2].xout; add[w-1].y1 <== add[w-2].yout; }
            add[w-1].x2 <== px[w];
            add[w-1].y2 <== py[w];
        }

        // base <- 16 * base for next window
        for (var k = 0; k < 4; k++) {
            var r2[2] = bjjAdd(bx, by, bx, by);
            bx = r2[0]; by = r2[1];
        }
    }
    out[0] <== add[NW-2].xout;
    out[1] <== add[NW-2].yout;
}

// Proves knowledge of sk with pk = sk*G, exposes the bits of sk for reuse.
// sk must be < 2^251 (the subgroup order is ~2^250.6, clients sample sk < order).
template KeyCheck() {
    signal input sk;
    signal input pk[2];
    signal output bits[251];

    component n2b = Num2Bits(251);
    n2b.in <== sk;
    component mul = FixedMul(251);
    for (var i = 0; i < 251; i++) {
        mul.bits[i] <== n2b.out[i];
        bits[i] <== n2b.out[i];
    }
    pk[0] === mul.out[0];
    pk[1] === mul.out[1];
}

// ---------------------------------------------------------------------------
// Shared-base windowed multiplication.
// When many scalars multiply the SAME variable point P (the aggregate key in the
// shuffle), build a table once: T[w][j] = j * 16^w * P (j = 0..15, 63 windows of
// 4 bits = 252 bits), then each multiplication is 63 mux-selections + 62 adds.
// Uses complete twisted-Edwards formulas, so identity entries (j = 0) are fine.
// ---------------------------------------------------------------------------
template PointTable() {
    signal input p[2];
    signal output t[63][16][2];

    component dbl[62][4];
    component add[63][14];
    signal base[63][2];
    base[0][0] <== p[0];
    base[0][1] <== p[1];

    for (var w = 0; w < 63; w++) {
        t[w][0][0] <== 0;
        t[w][0][1] <== 1;
        t[w][1][0] <== base[w][0];
        t[w][1][1] <== base[w][1];
        for (var j = 2; j < 16; j++) {
            add[w][j-2] = BabyAdd();
            add[w][j-2].x1 <== t[w][j-1][0];
            add[w][j-2].y1 <== t[w][j-1][1];
            add[w][j-2].x2 <== base[w][0];
            add[w][j-2].y2 <== base[w][1];
            t[w][j][0] <== add[w][j-2].xout;
            t[w][j][1] <== add[w][j-2].yout;
        }
        if (w < 62) {
            for (var k = 0; k < 4; k++) {
                dbl[w][k] = BabyDbl();
                if (k == 0) {
                    dbl[w][k].x <== base[w][0];
                    dbl[w][k].y <== base[w][1];
                } else {
                    dbl[w][k].x <== dbl[w][k-1].xout;
                    dbl[w][k].y <== dbl[w][k-1].yout;
                }
            }
            base[w+1][0] <== dbl[w][3].xout;
            base[w+1][1] <== dbl[w][3].yout;
        }
    }
}

// Select t[s] (s = 4-bit little-endian index) with a binary mux tree: 30 constraints.
template MuxPoint16() {
    signal input t[16][2];
    signal input s[4];
    signal output out[2];
    signal l1[8][2];
    signal l2[4][2];
    signal l3[2][2];
    for (var c = 0; c < 2; c++) {
        for (var i = 0; i < 8; i++) l1[i][c] <== t[2*i][c] + s[0] * (t[2*i+1][c] - t[2*i][c]);
        for (var i = 0; i < 4; i++) l2[i][c] <== l1[2*i][c] + s[1] * (l1[2*i+1][c] - l1[2*i][c]);
        for (var i = 0; i < 2; i++) l3[i][c] <== l2[2*i][c] + s[2] * (l2[2*i+1][c] - l2[2*i][c]);
        out[c] <== l3[0][c] + s[3] * (l3[1][c] - l3[0][c]);
    }
}

// out = bits * P using a precomputed PointTable of P. bits has 251 entries (bit 251 = 0).
template TableMul() {
    signal input bits[251];
    signal input t[63][16][2];
    signal output out[2];

    component mux[63];
    component add[62];
    for (var w = 0; w < 63; w++) {
        mux[w] = MuxPoint16();
        for (var j = 0; j < 16; j++) {
            mux[w].t[j][0] <== t[w][j][0];
            mux[w].t[j][1] <== t[w][j][1];
        }
        for (var k = 0; k < 4; k++) {
            if (4*w + k < 251) {
                mux[w].s[k] <== bits[4*w + k];
            } else {
                mux[w].s[k] <== 0;
            }
        }
        if (w > 0) {
            add[w-1] = BabyAdd();
            if (w == 1) {
                add[w-1].x1 <== mux[0].out[0];
                add[w-1].y1 <== mux[0].out[1];
            } else {
                add[w-1].x1 <== add[w-2].xout;
                add[w-1].y1 <== add[w-2].yout;
            }
            add[w-1].x2 <== mux[w].out[0];
            add[w-1].y2 <== mux[w].out[1];
        }
    }
    out[0] <== add[61].xout;
    out[1] <== add[61].yout;
}

// out = bits * P for an arbitrary subgroup point P.
template MulAny() {
    signal input bits[251];
    signal input p[2];
    signal output out[2];
    component mul = EscalarMulAny(251);
    for (var i = 0; i < 251; i++) mul.e[i] <== bits[i];
    mul.p[0] <== p[0];
    mul.p[1] <== p[1];
    out[0] <== mul.out[0];
    out[1] <== mul.out[1];
}
