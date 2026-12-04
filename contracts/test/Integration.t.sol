// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, console} from "forge-std/Test.sol";
import {IndianPoker} from "../src/IndianPoker.sol";
import {ShuffleVerifier} from "../src/verifiers/ShuffleVerifier.sol";
import {RevealVerifier} from "../src/verifiers/RevealVerifier.sol";
import {ShareVerifier} from "../src/verifiers/ShareVerifier.sol";

/// Full 3-player hand with REAL Groth16 proofs (fixture from sdk/scripts/gen-fixture.ts).
contract IntegrationTest is Test {
    IndianPoker poker;
    address[3] players;
    string json;

    function setUp() public {
        poker = new IndianPoker(address(new ShuffleVerifier()), address(new RevealVerifier()), address(new ShareVerifier()));
        json = vm.readFile("test/vectors/fixture3.json");
        for (uint256 i = 0; i < 3; i++) {
            players[i] = makeAddr(string(abi.encodePacked("player", vm.toString(i))));
            vm.deal(players[i], 10 ether);
        }
    }

    function _arr(string memory key) internal view returns (uint256[] memory) {
        return vm.parseJsonUintArray(json, key);
    }

    function _proof(uint256[] memory flat, uint256 i) internal pure returns (uint256[8] memory p) {
        for (uint256 j = 0; j < 8; j++) p[j] = flat[i * 8 + j];
    }

    function _act(uint256 id) internal {
        IndianPoker.HandView memory h = poker.getHand(id);
        vm.prank(players[h.seatOf[h.toAct]]);
        poker.act(id, IndianPoker.Act.CheckCall, 0);
    }

    function _reveal(uint256 id, uint256 me, uint8[] memory positions, uint256[] memory D, uint256[] memory P, uint256 offset)
        internal
    {
        uint256 k = positions.length;
        uint256[2][] memory d = new uint256[2][](k);
        uint256[8][] memory pr = new uint256[8][](k);
        for (uint256 i = 0; i < k; i++) {
            d[i] = [D[2 * (offset + i)], D[2 * (offset + i) + 1]];
            pr[i] = _proof(P, offset + i);
        }
        vm.prank(players[me]);
        uint256 g = gasleft();
        poker.submitReveals(id, positions, d, pr);
        console.log("  reveal x%d gas: %d", k, g - gasleft());
    }

    function test_FullHandWithRealProofs() public {
        uint256 t = poker.createTable(
            "real",
            IndianPoker.TableConfig({
                smallBlind: 1 gwei,
                bigBlind: 2 gwei,
                minBuyIn: 100 gwei,
                maxBuyIn: 1 ether,
                maxPlayers: 3,
                actionTimeout: 60,
                cryptoTimeout: 120
            })
        );
        uint256[] memory pks = _arr(".pks");
        uint256[] memory pok = _arr(".pok");
        for (uint8 i = 0; i < 3; i++) {
            vm.prank(players[i]);
            uint256 g = gasleft();
            poker.join{value: 1000 gwei}(t, i, 1000 gwei, [pks[2 * i], pks[2 * i + 1]], _proof(pok, i), address(0));
            if (i == 0) console.log("join gas: %d", g - gasleft());
        }

        // a forged key-knowledge proof is rejected
        address mallory = makeAddr("mallory");
        vm.deal(mallory, 1 ether);
        vm.prank(mallory);
        vm.expectRevert();
        poker.join{value: 1000 gwei}(t, 2, 1000 gwei, [pks[0], pks[1]], _proof(pok, 1), address(0));

        vm.prank(players[0]);
        poker.startHand(t);
        uint256 id = 1;

        // shuffles
        uint256[] memory decks = _arr(".shuffleDecks");
        uint256[] memory sp = _arr(".shuffleProofs");
        uint256[208] memory prev;
        {
            // initial deck is reconstructed from the first shuffle's public inputs by the client;
            // here we rebuild it from the contract's card encoding
            (uint256 x, uint256 y) = (5299619240641551281634865583518297030282874472190772894086521144482721001553, 16950150798460657717958625567821834550301663161624707787222815936182638968203);
            for (uint256 i = 0; i < 52; i++) {
                prev[52 + i] = 1;
                prev[104 + i] = x;
                prev[156 + i] = y;
                (x, y) = _bjjAdd(x, y);
            }
        }
        for (uint256 k = 0; k < 3; k++) {
            uint256[208] memory next;
            for (uint256 i = 0; i < 208; i++) next[i] = decks[k * 208 + i];
            // wrong prover order is rejected
            if (k == 0) {
                vm.prank(players[1]);
                vm.expectRevert(IndianPoker.NotYourTurn.selector);
                poker.submitShuffle(id, prev, next, _proof(sp, k));
            }
            vm.prank(players[k]);
            uint256 g = gasleft();
            poker.submitShuffle(id, prev, next, _proof(sp, k));
            console.log("shuffle gas: %d", g - gasleft());
            prev = next;
        }

        // deal
        uint256[] memory ownD = _arr(".dealOwnD");
        uint256[] memory ownP = _arr(".dealOwnProofs");
        uint256[] memory subPos = _arr(".dealSubPos");
        uint256[] memory subEnv = _arr(".dealSubEnv");
        uint256[] memory subP = _arr(".dealSubProofs");
        for (uint256 me = 0; me < 3; me++) {
            uint256[2][2] memory d = [[ownD[4 * me], ownD[4 * me + 1]], [ownD[4 * me + 2], ownD[4 * me + 3]]];
            uint256[8][2] memory p = [_proof(ownP, 2 * me), _proof(ownP, 2 * me + 1)];
            IndianPoker.ShareSub[] memory subs = new IndianPoker.ShareSub[](4);
            for (uint256 i = 0; i < 4; i++) {
                uint256 idx = me * 4 + i;
                subs[i].pos = uint8(subPos[idx]);
                for (uint256 j = 0; j < 8; j++) subs[i].envelopes[j] = subEnv[idx * 8 + j];
                subs[i].proof = _proof(subP, idx);
            }
            vm.prank(players[me]);
            uint256 g = gasleft();
            poker.submitDeal(id, d, p, subs);
            console.log("deal gas: %d", g - gasleft());
        }
        IndianPoker.HandView memory h = poker.getHand(id);
        assertEq(uint8(h.phase), uint8(IndianPoker.Phase.Preflop));
        // no hole card is decodable on-chain after the deal
        for (uint256 pos = 0; pos < 6; pos++) assertEq(h.card[pos], 0);

        // preflop: UTG (seat0) call, SB call, BB check
        _act(id); _act(id); _act(id);
        assertEq(uint8(poker.getHand(id).phase), uint8(IndianPoker.Phase.FlopReveal));

        string[3] memory names = ["flop", "turn", "river"];
        uint8[3] memory starts = [6, 9, 10];
        uint8[3] memory counts = [3, 1, 1];
        for (uint256 s = 0; s < 3; s++) {
            uint256[] memory D = _arr(string.concat(".", names[s], "D"));
            uint256[] memory P = _arr(string.concat(".", names[s], "Proofs"));
            for (uint256 me = 0; me < 3; me++) {
                uint8[] memory pos = new uint8[](counts[s]);
                for (uint8 i = 0; i < counts[s]; i++) pos[i] = starts[s] + i;
                _reveal(id, me, pos, D, P, me * counts[s]);
            }
            _act(id); _act(id); _act(id);
        }
        assertEq(uint8(poker.getHand(id).phase), uint8(IndianPoker.Phase.Showdown));

        uint256[] memory sdD = _arr(".showdownD");
        uint256[] memory sdP = _arr(".showdownProofs");
        uint256[] memory sdPos = _arr(".showdownPos");
        for (uint256 me = 0; me < 3; me++) {
            uint8[] memory pos = new uint8[](4);
            for (uint256 i = 0; i < 4; i++) pos[i] = uint8(sdPos[me * 4 + i]);
            _reveal(id, me, pos, sdD, sdP, me * 4);
        }

        h = poker.getHand(id);
        assertEq(uint8(h.phase), uint8(IndianPoker.Phase.Complete));
        uint256[] memory truth = _arr(".truth");
        for (uint256 pos = 0; pos < 11; pos++) assertEq(h.card[pos], truth[pos] + 1, "decoded card");

        // chips are conserved
        (, IndianPoker.Seat[6] memory seats) = poker.getTable(t);
        assertEq(uint256(seats[0].stack) + seats[1].stack + seats[2].stack, 3000 gwei);
    }

    // BabyJubJub add for the test's initial-deck reconstruction
    function _bjjAdd(uint256 x1, uint256 y1) internal view returns (uint256, uint256) {
        uint256 Q = 21888242871839275222246405745257275088548364400416034343698204186575808495617;
        uint256 x2 = 5299619240641551281634865583518297030282874472190772894086521144482721001553;
        uint256 y2 = 16950150798460657717958625567821834550301663161624707787222815936182638968203;
        uint256 t = mulmod(168696, mulmod(mulmod(x1, x2, Q), mulmod(y1, y2, Q), Q), Q);
        uint256 xn = addmod(mulmod(x1, y2, Q), mulmod(y1, x2, Q), Q);
        uint256 yn = addmod(mulmod(y1, y2, Q), Q - mulmod(168700, mulmod(x1, x2, Q), Q), Q);
        return (mulmod(xn, _inv(addmod(1, t, Q), Q), Q), mulmod(yn, _inv(addmod(1, Q - t, Q), Q), Q));
    }

    function _inv(uint256 a, uint256 Q) internal view returns (uint256 r) {
        (bool ok, bytes memory out) = address(5).staticcall(abi.encode(32, 32, 32, a, Q - 2, Q));
        require(ok);
        r = abi.decode(out, (uint256));
    }
}
