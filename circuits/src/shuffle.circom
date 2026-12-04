pragma circom 2.1.6;

// Shuffle + re-encrypt a deck of N ElGamal ciphertexts under the aggregate key pk.
// Y = ReEnc(A·X), where A is a secret permutation matrix and R secret randomness.
// Adapted from Manta Network's zkShuffle (MIT).
//
// Deck layout (4N field elements): [c0.x[N], c0.y[N], c1.x[N], c1.y[N]]
// Public signals order: Y[4N] (outputs), pk[2], X[4N]

include "./lib.circom";

template Shuffle(N) {
    signal input pk[2];
    signal input X[4*N];
    signal input A[N*N];    // private permutation matrix
    signal input R[N];      // private randomness, each < 2^251
    signal output Y[4*N];

    // --- A is a permutation matrix
    for (var i = 0; i < N*N; i++) {
        A[i] * (A[i] - 1) === 0;
    }
    for (var i = 0; i < N; i++) {
        var row = 0;
        var col = 0;
        for (var j = 0; j < N; j++) {
            row += A[i*N + j];
            col += A[j*N + i];
        }
        row === 1;
        col === 1;
    }

    // --- B = A·X for each of the 4 coordinate vectors
    signal prod[4][N][N];
    signal B[4][N];
    for (var k = 0; k < 4; k++) {
        for (var i = 0; i < N; i++) {
            var acc = 0;
            for (var j = 0; j < N; j++) {
                prod[k][i][j] <== A[i*N + j] * X[k*N + j];
                acc += prod[k][i][j];
            }
            B[k][i] <== acc;
        }
    }

    // --- Re-encrypt: c0' = r*G + c0, c1' = r*pk + c1
    // pk is shared by all N multiplications, so precompute its window table once.
    component pkTable = PointTable();
    pkTable.p[0] <== pk[0];
    pkTable.p[1] <== pk[1];

    component rb[N];
    component rG[N];
    component rPk[N];
    component add0[N];
    component add1[N];
    for (var i = 0; i < N; i++) {
        rb[i] = Num2Bits(251);
        rb[i].in <== R[i];

        rG[i] = FixedMul(251);
        rPk[i] = TableMul();
        for (var b = 0; b < 251; b++) {
            rG[i].bits[b] <== rb[i].out[b];
            rPk[i].bits[b] <== rb[i].out[b];
        }
        for (var w = 0; w < 63; w++) {
            for (var j = 0; j < 16; j++) {
                rPk[i].t[w][j][0] <== pkTable.t[w][j][0];
                rPk[i].t[w][j][1] <== pkTable.t[w][j][1];
            }
        }

        add0[i] = BabyAdd();
        add0[i].x1 <== rG[i].out[0];
        add0[i].y1 <== rG[i].out[1];
        add0[i].x2 <== B[0][i];
        add0[i].y2 <== B[1][i];

        add1[i] = BabyAdd();
        add1[i].x1 <== rPk[i].out[0];
        add1[i].y1 <== rPk[i].out[1];
        add1[i].x2 <== B[2][i];
        add1[i].y2 <== B[3][i];

        Y[i]       <== add0[i].xout;
        Y[N + i]   <== add0[i].yout;
        Y[2*N + i] <== add1[i].xout;
        Y[3*N + i] <== add1[i].yout;
    }
}

component main {public [pk, X]} = Shuffle(52);
