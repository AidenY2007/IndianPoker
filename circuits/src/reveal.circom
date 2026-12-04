pragma circom 2.1.6;

// Public decryption share: d = sk * c0, where pk = sk * G.
// Anyone can then compute plaintext = c1 - sum(d_k) once every player's share is public.
// Public signals order: d[2] (output), pk[2], c0[2]

include "./lib.circom";

template Reveal() {
    signal input sk;
    signal input pk[2];
    signal input c0[2];
    signal output d[2];

    component key = KeyCheck();
    key.sk <== sk;
    key.pk[0] <== pk[0];
    key.pk[1] <== pk[1];

    component mul = MulAny();
    for (var i = 0; i < 251; i++) mul.bits[i] <== key.bits[i];
    mul.p[0] <== c0[0];
    mul.p[1] <== c0[1];
    d[0] <== mul.out[0];
    d[1] <== mul.out[1];
}

component main {public [pk, c0]} = Reveal();
