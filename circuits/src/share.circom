pragma circom 2.1.6;

// Private decryption shares (the "Indian" dealing step).
//
// The sender holds sk (pk = sk*G) and computes its share d = sk*c0 for a card that
// belongs to someone else. It must reach every other player EXCEPT the card's owner,
// so it is one-time-padded separately for each of V viewers:
//
//   S_v = sk * vpk_v                          (ECDH with the viewer)
//   h_v = Poseidon(S_v.x, S_v.y, tag, pk.x)   (pk.x makes the pad directional)
//   E_v = d + h_v * G
//
// Viewer v recomputes S_v = sk_v * pk and recovers d = E_v - h_v*G.
// Unused viewer slots are padded (by contract and clients) with the FIRST real viewer's key,
// never a public point: with vpk = G the pad would be Poseidon(pk, ...) and leak the share.
// Public signals order: E[V][2] (outputs), pk[2], c0[2], vpk[V][2], tag

include "./lib.circom";

template Share(V) {
    signal input sk;
    signal input pk[2];
    signal input c0[2];
    signal input vpk[V][2];
    signal input tag;
    signal output E[V][2];

    component key = KeyCheck();
    key.sk <== sk;
    key.pk[0] <== pk[0];
    key.pk[1] <== pk[1];

    component d = MulAny();
    for (var i = 0; i < 251; i++) d.bits[i] <== key.bits[i];
    d.p[0] <== c0[0];
    d.p[1] <== c0[1];

    component S[V];
    component h[V];
    component hb[V];
    component hG[V];
    component add[V];
    for (var v = 0; v < V; v++) {
        S[v] = MulAny();
        for (var i = 0; i < 251; i++) S[v].bits[i] <== key.bits[i];
        S[v].p[0] <== vpk[v][0];
        S[v].p[1] <== vpk[v][1];

        h[v] = Poseidon(4);
        h[v].inputs[0] <== S[v].out[0];
        h[v].inputs[1] <== S[v].out[1];
        h[v].inputs[2] <== tag;
        h[v].inputs[3] <== pk[0];

        hb[v] = Num2Bits_strict();
        hb[v].in <== h[v].out;

        hG[v] = FixedMul(254);
        for (var i = 0; i < 254; i++) hG[v].bits[i] <== hb[v].out[i];

        add[v] = BabyAdd();
        add[v].x1 <== d.out[0];
        add[v].y1 <== d.out[1];
        add[v].x2 <== hG[v].out[0];
        add[v].y2 <== hG[v].out[1];
        E[v][0] <== add[v].xout;
        E[v][1] <== add[v].yout;
    }
}

// MAX_PLAYERS = 6  ->  at most 4 viewers per (sender, card)
component main {public [pk, c0, vpk, tag]} = Share(4);
