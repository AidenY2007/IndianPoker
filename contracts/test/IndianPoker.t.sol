// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IndianPoker} from "../src/IndianPoker.sol";
import {BabyJubJub as BJJ} from "../src/BabyJubJub.sol";
import {HandEvaluator} from "../src/HandEvaluator.sol";

/// Accepts every proof. Lets us rig the deck to test game logic; real proofs are covered in Integration.t.sol.
contract MockVerifier {
    function verifyProof(uint256[2] calldata, uint256[2][2] calldata, uint256[2] calldata, uint256[418] calldata)
        external
        pure
        returns (bool)
    {
        return true;
    }

    function verifyProof(uint256[2] calldata, uint256[2][2] calldata, uint256[2] calldata, uint256[6] calldata)
        external
        pure
        returns (bool)
    {
        return true;
    }

    function verifyProof(uint256[2] calldata, uint256[2][2] calldata, uint256[2] calldata, uint256[21] calldata)
        external
        pure
        returns (bool)
    {
        return true;
    }
}

contract IndianPokerTest is Test {
    IndianPoker poker;
    address[6] players;
    uint256[2][52] cardPt;
    uint256[8] zeroProof;

    function setUp() public {
        MockVerifier m = new MockVerifier();
        poker = new IndianPoker(address(m), address(m), address(m));
        (uint256 x, uint256 y) = (BJJ.GX, BJJ.GY);
        for (uint256 i = 0; i < 52; i++) {
            cardPt[i] = [x, y];
            (x, y) = BJJ.add(x, y, BJJ.GX, BJJ.GY);
        }
        for (uint256 i = 0; i < 6; i++) {
            players[i] = makeAddr(string(abi.encodePacked("p", vm.toString(i))));
            vm.deal(players[i], 100 ether);
        }
        vm.warp(1_000_000);
    }

    // ------------------------------------------------------------ helpers

    function _card(string memory s) internal pure returns (uint8) {
        bytes memory b = bytes(s);
        bytes memory ranks = "23456789TJQKA";
        bytes memory suits = "shdc";
        uint8 r;
        uint8 su;
        for (uint8 i = 0; i < 13; i++) if (ranks[i] == b[0]) r = i;
        for (uint8 i = 0; i < 4; i++) if (suits[i] == b[1]) su = i;
        return su * 13 + r;
    }

    function _table(uint8 maxPlayers) internal returns (uint256) {
        return poker.createTable(
            "test",
            IndianPoker.TableConfig({
                smallBlind: 1,
                bigBlind: 2,
                minBuyIn: 2,
                maxBuyIn: 1000,
                maxPlayers: maxPlayers,
                actionTimeout: 60,
                cryptoTimeout: 120
            })
        );
    }

    function _join(uint256 t, uint8 seat, uint256 buyIn) internal {
        uint256[2] memory pk = cardPt[seat]; // distinct on-curve points
        vm.prank(players[seat]);
        poker.join{value: buyIn}(t, seat, buyIn, pk, zeroProof, address(0));
    }

    function _initialDeck() internal view returns (uint256[208] memory d) {
        for (uint256 i = 0; i < 52; i++) {
            d[i] = 0;
            d[52 + i] = 1;
            d[104 + i] = cardPt[i][0];
            d[156 + i] = cardPt[i][1];
        }
    }

    /// Deck whose dealt positions decode (with identity shares) to `cards`.
    function _riggedDeck(uint8[] memory cards) internal view returns (uint256[208] memory d) {
        bool[52] memory used;
        for (uint256 i = 0; i < cards.length; i++) used[cards[i]] = true;
        uint256 nextFree;
        for (uint256 i = 0; i < 52; i++) {
            uint256 c;
            if (i < cards.length) {
                c = cards[i];
            } else {
                while (used[nextFree]) nextFree++;
                c = nextFree;
                used[c] = true;
            }
            d[i] = BJJ.GX;
            d[52 + i] = BJJ.GY;
            d[104 + i] = cardPt[c][0];
            d[156 + i] = cardPt[c][1];
        }
    }

    function _hand(uint256 t) internal view returns (uint256 id, IndianPoker.HandView memory h) {
        (IndianPoker.Table memory tb,) = poker.getTable(t);
        id = tb.handId;
        h = poker.getHand(id);
    }

    function _addr(IndianPoker.HandView memory h, uint8 p) internal view returns (address) {
        return players[h.seatOf[p]];
    }

    /// Start a hand and run shuffle + deal with a rigged deck.
    function _startRigged(uint256 t, uint8[] memory cards) internal returns (uint256 id) {
        vm.prank(players[0]);
        poker.startHand(t);
        IndianPoker.HandView memory h;
        (id, h) = _hand(t);
        uint256[208] memory prev = _initialDeck();
        uint256[208] memory next = _riggedDeck(cards);
        for (uint8 p = 0; p < h.n; p++) {
            vm.prank(_addr(h, p));
            poker.submitShuffle(id, prev, next, zeroProof);
            prev = next;
        }
        for (uint8 p = 0; p < h.n; p++) _deal(id, h, p);
    }

    function _deal(uint256 id, IndianPoker.HandView memory h, uint8 p) internal {
        uint256[2][2] memory ownD = [[uint256(0), 1], [uint256(0), 1]];
        uint256[8][2] memory proofs;
        uint256 cnt = h.n > 2 ? 2 * (uint256(h.n) - 1) : 0;
        IndianPoker.ShareSub[] memory subs = new IndianPoker.ShareSub[](cnt);
        uint256 k;
        if (h.n > 2) {
            for (uint8 pos = 0; pos < 2 * h.n; pos++) {
                if (pos / 2 == p) continue;
                subs[k].pos = pos;
                k++;
            }
        }
        vm.prank(_addr(h, p));
        poker.submitDeal(id, ownD, proofs, subs);
    }

    function _reveal(uint256 id, address who, uint8[] memory positions) internal {
        uint256[2][] memory d = new uint256[2][](positions.length);
        uint256[8][] memory pr = new uint256[8][](positions.length);
        for (uint256 i = 0; i < positions.length; i++) d[i] = [uint256(0), 1];
        vm.prank(who);
        poker.submitReveals(id, positions, d, pr);
    }

    /// Every participant reveals whatever the current phase requires.
    function _revealPhase(uint256 t) internal {
        (uint256 id, IndianPoker.HandView memory h) = _hand(t);
        uint8 b = 2 * h.n;
        for (uint8 p = 0; p < h.n; p++) {
            if (h.foldedMask & (1 << p) != 0) continue;
            uint8[] memory tmp = new uint8[](17);
            uint256 c;
            if (h.phase == IndianPoker.Phase.FlopReveal) {
                tmp[c++] = b; tmp[c++] = b + 1; tmp[c++] = b + 2;
            } else if (h.phase == IndianPoker.Phase.TurnReveal) {
                tmp[c++] = b + 3;
            } else if (h.phase == IndianPoker.Phase.RiverReveal) {
                tmp[c++] = b + 4;
            } else if (h.phase == IndianPoker.Phase.Showdown) {
                for (uint8 j = 0; j < 5; j++) if (h.shareMask[b + j] & (1 << p) == 0) tmp[c++] = b + j;
                for (uint8 o = 0; o < h.n; o++) {
                    if (o == p || h.foldedMask & (1 << o) != 0) continue;
                    if (h.shareMask[2 * o] & (1 << p) == 0) tmp[c++] = 2 * o;
                    if (h.shareMask[2 * o + 1] & (1 << p) == 0) tmp[c++] = 2 * o + 1;
                }
            } else {
                revert("not a reveal phase");
            }
            uint8[] memory pos = new uint8[](c);
            for (uint256 i = 0; i < c; i++) pos[i] = tmp[i];
            if (c > 0) _reveal(id, _addr(h, p), pos);
        }
    }

    function _act(uint256 t, IndianPoker.Act a, uint128 amt) internal {
        (uint256 id, IndianPoker.HandView memory h) = _hand(t);
        vm.prank(_addr(h, h.toAct));
        poker.act(id, a, amt);
    }

    function _call(uint256 t) internal {
        _act(t, IndianPoker.Act.CheckCall, 0);
    }

    function _stack(uint256 t, uint8 seat) internal view returns (uint128) {
        (, IndianPoker.Seat[6] memory s) = poker.getTable(t);
        return s[seat].stack;
    }

    function _phase(uint256 t) internal view returns (IndianPoker.Phase) {
        (, IndianPoker.HandView memory h) = _hand(t);
        return h.phase;
    }

    function _cards(string memory a, string memory b, string memory c, string memory d, string memory e, string memory f, string memory g, string memory h_, string memory i)
        internal
        pure
        returns (uint8[] memory r)
    {
        r = new uint8[](9);
        r[0] = _card(a); r[1] = _card(b); r[2] = _card(c); r[3] = _card(d); r[4] = _card(e);
        r[5] = _card(f); r[6] = _card(g); r[7] = _card(h_); r[8] = _card(i);
    }

    // ------------------------------------------------------------ tests

    function test_HeadsUpCheckDownShowdown() public {
        uint256 t = _table(2);
        _join(t, 0, 100);
        _join(t, 1, 100);
        // p0: As Ad   p1: Ks Kd   board: 2c 7h 9d Jc 3s  -> p0 wins with aces
        uint256 id = _startRigged(t, _cards("As", "Ad", "Ks", "Kd", "2c", "7h", "9d", "Jc", "3s"));
        IndianPoker.HandView memory h = poker.getHand(id);
        assertEq(uint8(h.phase), uint8(IndianPoker.Phase.Preflop));
        // button = seat 0 (first seat after initial button 1) posts SB and acts first heads-up
        assertEq(h.buttonIdx, 0);
        assertEq(h.toAct, 0);
        assertEq(h.contributed[0], 1);
        assertEq(h.contributed[1], 2);

        _call(t); // SB completes
        _call(t); // BB checks
        assertEq(uint8(_phase(t)), uint8(IndianPoker.Phase.FlopReveal));
        _revealPhase(t);
        (, h) = _hand(t);
        assertEq(h.card[4], _card("2c") + 1);
        assertEq(h.toAct, 1, "BB acts first postflop heads-up");
        _call(t); _call(t);
        _revealPhase(t);
        _call(t); _call(t);
        _revealPhase(t);
        _call(t); _call(t);
        assertEq(uint8(_phase(t)), uint8(IndianPoker.Phase.Showdown));
        _revealPhase(t);
        assertEq(uint8(_phase(t)), uint8(IndianPoker.Phase.Complete));
        assertEq(_stack(t, 0), 102);
        assertEq(_stack(t, 1), 98);
    }

    function test_FoldWinNeedsNoReveal() public {
        uint256 t = _table(3);
        _join(t, 0, 100);
        _join(t, 1, 100);
        _join(t, 2, 100);
        _startRigged(t, _cards("As", "Ad", "Ks", "Kd", "Qs", "Qd", "2c", "7h", "9d"));
        // 3-handed: button seat0, SB seat1, BB seat2, UTG = seat0
        (, IndianPoker.HandView memory h) = _hand(t);
        assertEq(h.toAct, 0);
        _act(t, IndianPoker.Act.Raise, 6); // seat0 raises to 6
        _act(t, IndianPoker.Act.Fold, 0); // SB folds
        _act(t, IndianPoker.Act.Fold, 0); // BB folds
        assertEq(uint8(_phase(t)), uint8(IndianPoker.Phase.Complete));
        assertEq(_stack(t, 0), 103);
        assertEq(_stack(t, 1), 99);
        assertEq(_stack(t, 2), 98);
    }

    function test_SidePotsThreeWayAllIn() public {
        uint256 t = _table(3);
        _join(t, 0, 50); // best hand, short stack
        _join(t, 1, 100); // second best
        _join(t, 2, 200); // worst
        // p0 AA, p1 KK, p2 QQ, dry board
        _startRigged(t, _cards("As", "Ad", "Ks", "Kd", "Qs", "Qd", "2c", "7h", "9d"));
        // now add turn+river: rigged deck had only 9 cards set; positions 9, 10 = cards 9, 10 (Js, Qs?) - pick safe ones
        _act(t, IndianPoker.Act.Raise, 50); // seat0 all-in 50
        _act(t, IndianPoker.Act.Raise, 100); // SB seat1 all-in 100
        _act(t, IndianPoker.Act.Raise, 200); // BB seat2 all-in 200
        assertEq(uint8(_phase(t)), uint8(IndianPoker.Phase.Showdown));
        _revealPhase(t);
        assertEq(uint8(_phase(t)), uint8(IndianPoker.Phase.Complete));
        // main pot 150 -> p0; side pot (100-50)*2 = 100 -> p1; uncalled 100 back to p2
        assertEq(_stack(t, 0), 150);
        assertEq(_stack(t, 1), 100);
        assertEq(_stack(t, 2), 100);
    }

    function test_SplitPotOddChip() public {
        uint256 t = _table(3);
        _join(t, 0, 100);
        _join(t, 1, 100);
        _join(t, 2, 100);
        // p0 and p1 both play the board straight, p2 folds after SB/BB
        // board: 9c Th Jd Qs Kc  (positions 6..10)
        uint8[] memory c = new uint8[](11);
        c[0] = _card("2s"); c[1] = _card("3d");
        c[2] = _card("2h"); c[3] = _card("3c");
        c[4] = _card("4s"); c[5] = _card("5s");
        c[6] = _card("9c"); c[7] = _card("Th"); c[8] = _card("Jd"); c[9] = _card("Qs"); c[10] = _card("Kc");
        _startRigged(t, c);
        _call(t); // seat0 calls 2
        _call(t); // seat1 (SB) completes
        _act(t, IndianPoker.Act.Fold, 0); // seat2 (BB) folds -> pot 6, wait BB could check; fold is legal
        // seat2 folded with 2 in. Now p0 and p1 check it down.
        (uint256 id, IndianPoker.HandView memory h) = _hand(t);
        // folded seat2 dumps all its shares so the hand can proceed without it
        uint8[] memory all = new uint8[](11);
        for (uint8 i = 0; i < 11; i++) all[i] = i;
        // own hole shares (4,5) already public from deal -> skip them
        uint8[] memory dump = new uint8[](9);
        uint256 k;
        for (uint8 i = 0; i < 11; i++) if (i != 4 && i != 5) dump[k++] = i;
        _reveal(id, _addr(h, 2), dump);
        for (uint256 street = 0; street < 3; street++) {
            _revealPhase(t);
            _call(t); _call(t);
        }
        _revealPhase(t);
        assertEq(uint8(_phase(t)), uint8(IndianPoker.Phase.Complete));
        // pot = 2 + 2 + 2 = 6, split 3/3
        assertEq(_stack(t, 0), 101);
        assertEq(_stack(t, 1), 101);
        assertEq(_stack(t, 2), 98);
    }

    function test_MinRaiseAndShortAllInDoesNotReopen() public {
        uint256 t = _table(3);
        _join(t, 0, 100);
        _join(t, 1, 100);
        _join(t, 2, 15); // BB short stack
        _startRigged(t, _cards("As", "Ad", "Ks", "Kd", "Qs", "Qd", "2c", "7h", "9d"));
        (uint256 id, IndianPoker.HandView memory h) = _hand(t);
        // UTG seat0: raise to 3 is below min-raise (2 + 2 = 4)
        vm.prank(_addr(h, 0));
        vm.expectRevert(IndianPoker.BadAmount.selector);
        poker.act(id, IndianPoker.Act.Raise, 3);
        _act(t, IndianPoker.Act.Raise, 10); // seat0 raises to 10 (raise by 8)
        _call(t); // seat1 calls 10
        _act(t, IndianPoker.Act.Raise, 15); // seat2 short all-in to 15 (raise by 5 < 8)
        (, h) = _hand(t);
        // seat0 already acted: may only call or fold
        assertEq(h.toAct, 0);
        vm.prank(_addr(h, 0));
        vm.expectRevert(IndianPoker.NotAllowed.selector);
        poker.act(id, IndianPoker.Act.Raise, 40);
        _call(t);
        _call(t);
        assertEq(uint8(_phase(t)), uint8(IndianPoker.Phase.FlopReveal));
    }

    function test_BettingTimeoutAutoFolds() public {
        uint256 t = _table(2);
        _join(t, 0, 100);
        _join(t, 1, 100);
        uint256 id = _startRigged(t, _cards("As", "Ad", "Ks", "Kd", "2c", "7h", "9d", "Jc", "3s"));
        vm.expectRevert(IndianPoker.TooEarly.selector);
        poker.claimTimeout(id);
        vm.warp(block.timestamp + 61);
        poker.claimTimeout(id); // SB facing 1 more -> folds
        assertEq(uint8(_phase(t)), uint8(IndianPoker.Phase.Complete));
        assertEq(_stack(t, 0), 99);
        assertEq(_stack(t, 1), 101);
    }

    function test_CryptoTimeoutSlashesStaller() public {
        uint256 t = _table(3);
        _join(t, 0, 100);
        _join(t, 1, 100);
        _join(t, 2, 100);
        vm.prank(players[0]);
        poker.startHand(t);
        (uint256 id, IndianPoker.HandView memory h) = _hand(t);
        vm.prank(_addr(h, 0));
        poker.submitShuffle(id, _initialDeck(), _initialDeck(), zeroProof);
        // participant 1 never shuffles
        vm.warp(block.timestamp + 121);
        uint256 before = players[1].balance;
        poker.claimTimeout(id);
        assertEq(uint8(_phase(t)), uint8(IndianPoker.Phase.Complete));
        // staller (SB, posted 1) forfeits its blind + 10 BB = 21, split between the other two
        // (odd chip to the first), BB's blind is refunded; staller is removed with 79
        assertEq(_stack(t, 0), 111);
        assertEq(_stack(t, 2), 110);
        assertEq(players[1].balance - before, 79);
        (, IndianPoker.Seat[6] memory s) = poker.getTable(t);
        assertFalse(s[1].occupied);
    }

    function test_ActiveCannotRevealOpponentHoleEarly() public {
        uint256 t = _table(3);
        _join(t, 0, 100);
        _join(t, 1, 100);
        _join(t, 2, 100);
        uint256 id = _startRigged(t, _cards("As", "Ad", "Ks", "Kd", "Qs", "Qd", "2c", "7h", "9d"));
        (, IndianPoker.HandView memory h) = _hand(t);
        uint8[] memory pos = new uint8[](1);
        pos[0] = 0; // participant 0's hole card
        uint256[2][] memory d = new uint256[2][](1);
        d[0] = [uint256(0), 1];
        uint256[8][] memory pr = new uint256[8][](1);
        vm.prank(_addr(h, 1));
        vm.expectRevert(IndianPoker.NotAllowed.selector);
        poker.submitReveals(id, pos, d, pr);
        // board cards are also locked until the flop reveal
        pos[0] = 6;
        vm.prank(_addr(h, 1));
        vm.expectRevert(IndianPoker.NotAllowed.selector);
        poker.submitReveals(id, pos, d, pr);
    }

    function test_LeaveBetweenHandsCashesOut() public {
        uint256 t = _table(2);
        _join(t, 0, 100);
        uint256 before = players[0].balance;
        vm.prank(players[0]);
        poker.leave(t);
        assertEq(players[0].balance - before, 100);
    }

    function test_NextHandRotatesButton() public {
        uint256 t = _table(3);
        _join(t, 0, 100);
        _join(t, 1, 100);
        _join(t, 2, 100);
        _startRigged(t, _cards("As", "Ad", "Ks", "Kd", "Qs", "Qd", "2c", "7h", "9d"));
        _act(t, IndianPoker.Act.Fold, 0);
        _act(t, IndianPoker.Act.Fold, 0);
        (, IndianPoker.HandView memory h1) = _hand(t);
        assertEq(h1.seatOf[h1.buttonIdx], 0);
        _startRigged(t, _cards("As", "Ad", "Ks", "Kd", "Qs", "Qd", "2c", "7h", "9d"));
        (, IndianPoker.HandView memory h2) = _hand(t);
        assertEq(h2.seatOf[h2.buttonIdx], 1);
    }

    function test_EvaluatorVectors() public view {
        string memory json = vm.readFile("test/vectors/hands.json");
        uint256[] memory scores = vm.parseJsonUintArray(json, ".scores");
        uint256[] memory flat = vm.parseJsonUintArray(json, ".cards");
        for (uint256 i = 0; i < scores.length; i++) {
            uint8[7] memory c;
            for (uint256 j = 0; j < 7; j++) c[j] = uint8(flat[i * 7 + j]);
            assertEq(HandEvaluator.evaluate(c), scores[i]);
        }
    }
}
