// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BabyJubJub as BJJ} from "./BabyJubJub.sol";
import {HandEvaluator} from "./HandEvaluator.sol";

interface IShuffleVerifier {
    function verifyProof(uint256[2] calldata, uint256[2][2] calldata, uint256[2] calldata, uint256[418] calldata)
        external
        view
        returns (bool);
}

interface IRevealVerifier {
    function verifyProof(uint256[2] calldata, uint256[2][2] calldata, uint256[2] calldata, uint256[6] calldata)
        external
        view
        returns (bool);
}

interface IShareVerifier {
    function verifyProof(uint256[2] calldata, uint256[2][2] calldata, uint256[2] calldata, uint256[21] calldata)
        external
        view
        returns (bool);
}

/// @title Indian Hold'em — No-limit Texas Hold'em where you can't see your own hole cards.
/// @notice Cards are ElGamal ciphertexts on BabyJubJub under the hand's aggregate key.
/// Nobody (including this contract) knows the deck order: every participant shuffles and
/// re-encrypts it with a Groth16 proof. A card is readable only with every participant's
/// decryption share. For your hole cards, your own share is public while your opponents
/// exchange theirs privately (one-time-padded, proven correct on-chain), so everybody can
/// read your cards except you.
contract IndianPoker {
    // ------------------------------------------------------------------ constants

    uint256 public constant MAX_PLAYERS = 6;
    uint256 public constant DECK = 52;
    uint256 public constant VIEWERS = 4;
    uint256 internal constant MAX_DEALT = 2 * MAX_PLAYERS + 5;

    enum Phase {
        None,
        Shuffle,
        Deal,
        Preflop,
        FlopReveal,
        Flop,
        TurnReveal,
        Turn,
        RiverReveal,
        River,
        Showdown,
        Complete
    }

    enum Act {
        Fold,
        CheckCall,
        Raise
    }

    // ------------------------------------------------------------------ storage

    struct TableConfig {
        uint128 smallBlind;
        uint128 bigBlind;
        uint128 minBuyIn;
        uint128 maxBuyIn;
        uint8 maxPlayers;
        uint32 actionTimeout; // seconds per betting decision
        uint32 cryptoTimeout; // seconds per shuffle / deal / reveal step
    }

    struct Seat {
        address owner;
        address session; // hot key allowed to act for the owner
        uint256 pkx;
        uint256 pky;
        uint128 stack;
        bool occupied;
        bool leaving;
        uint8 timeouts;
    }

    struct Table {
        string name;
        address creator;
        TableConfig cfg;
        uint8 button; // seat index
        uint256 handId; // current / last hand (0 = none yet)
        uint256 handsPlayed;
    }

    struct Hand {
        uint256 tableId;
        Phase phase;
        uint8 n;
        uint8 buttonIdx; // participant index of the button
        uint8 shuffleStep;
        uint8 toAct;
        uint8 dealtMask;
        uint8 foldedMask;
        uint8 allInMask;
        uint8 needsAction;
        uint8 actedMask; // acted since last full raise
        uint8 lockedMask; // may only call/fold (short all-in did not reopen action)
        uint64 deadline;
        uint64 startBlock;
        uint128 currentBet;
        uint128 minRaise;
        bytes32 deckHash;
        uint256 pkx;
        uint256 pky;
        uint8[6] seatOf;
        uint128[6] streetBet;
        uint128[6] contributed;
        uint256[17] c0x;
        uint256[17] c0y;
        uint256[17] c1x;
        uint256[17] c1y;
        uint256[17] dx; // sum of public decryption shares
        uint256[17] dy;
        uint8[17] shareMask;
        uint8[17] card; // card index + 1, 0 = unknown
    }

    IShuffleVerifier public immutable shuffleVerifier;
    IRevealVerifier public immutable revealVerifier;
    IShareVerifier public immutable shareVerifier;

    bytes32 public immutable initialDeckHash;
    mapping(uint256 => uint8) public cardOfX; // plaintext point x -> card index + 1
    uint256[52] internal cardY;

    uint256 public tableCount;
    uint256 public handCount;
    mapping(uint256 => Table) internal tables;
    mapping(uint256 => Seat[6]) internal seats;
    mapping(uint256 => Hand) internal hands;
    mapping(uint256 => mapping(address => uint8)) public seatOfAddress; // owner/session -> seat + 1
    mapping(address => uint256) public pendingWithdrawals;

    uint256 private _lock = 1;

    // ------------------------------------------------------------------ events

    event TableCreated(uint256 indexed tableId, address indexed creator, string name, TableConfig cfg);
    event PlayerJoined(uint256 indexed tableId, uint8 seat, address indexed owner, address session, uint256 buyIn);
    event PlayerLeft(uint256 indexed tableId, uint8 seat, address indexed owner, uint256 cashout);
    event HandStarted(uint256 indexed tableId, uint256 indexed handId, uint8 n, uint8[6] seatOf, uint8 buttonIdx);
    event DeckShuffled(uint256 indexed handId, uint8 step, uint256[208] deck);
    event PrivateShares(uint256 indexed handId, uint8 indexed sender, uint8 pos, uint256[8] envelopes);
    event ShareRevealed(uint256 indexed handId, uint8 indexed participant, uint8 pos);
    event CardRevealed(uint256 indexed handId, uint8 pos, uint8 card);
    event PlayerAction(uint256 indexed handId, uint8 indexed participant, Act action, uint128 amount, uint128 total);
    event PhaseChanged(uint256 indexed handId, Phase phase, uint64 deadline);
    event Payout(uint256 indexed handId, uint8 indexed participant, uint128 amount, uint256 score);
    event HandAborted(uint256 indexed handId, uint8 offendersMask, uint128 penaltyEach);
    event HandComplete(uint256 indexed tableId, uint256 indexed handId);

    // ------------------------------------------------------------------ errors

    error BadConfig();
    error BadSeat();
    error NotSeated();
    error WrongPhase();
    error NotYourTurn();
    error InvalidProof();
    error BadAmount();
    error NotAllowed();
    error TooEarly();

    modifier nonReentrant() {
        require(_lock == 1, "reentrant");
        _lock = 2;
        _;
        _lock = 1;
    }

    constructor(address _shuffle, address _reveal, address _share) {
        shuffleVerifier = IShuffleVerifier(_shuffle);
        revealVerifier = IRevealVerifier(_reveal);
        shareVerifier = IShareVerifier(_share);

        // Card i <-> M_i = (i+1) * G. Initial deck: c0 = identity, c1 = M_i.
        uint256[208] memory deck;
        (uint256 x, uint256 y) = (BJJ.GX, BJJ.GY);
        for (uint256 i = 0; i < DECK; i++) {
            cardOfX[x] = uint8(i + 1);
            cardY[i] = y;
            deck[i] = 0;
            deck[DECK + i] = 1;
            deck[2 * DECK + i] = x;
            deck[3 * DECK + i] = y;
            (x, y) = BJJ.add(x, y, BJJ.GX, BJJ.GY);
        }
        initialDeckHash = keccak256(abi.encodePacked(deck));
    }

    // ================================================================== tables & seats

    function createTable(string calldata name, TableConfig calldata cfg) external returns (uint256 tableId) {
        if (
            cfg.bigBlind == 0 || cfg.smallBlind == 0 || cfg.smallBlind > cfg.bigBlind || cfg.minBuyIn < cfg.bigBlind
                || cfg.maxBuyIn < cfg.minBuyIn || cfg.maxPlayers < 2 || cfg.maxPlayers > MAX_PLAYERS
                || cfg.actionTimeout < 10 || cfg.cryptoTimeout < 30
        ) revert BadConfig();
        tableId = ++tableCount;
        Table storage t = tables[tableId];
        t.name = name;
        t.creator = msg.sender;
        t.cfg = cfg;
        t.button = cfg.maxPlayers - 1;
        emit TableCreated(tableId, msg.sender, name, cfg);
    }

    /// @param pk BabyJubJub public key for this table.
    /// @param pokProof reveal-circuit proof with c0 = G, which proves knowledge of sk (prevents rogue keys).
    /// @param session hot wallet allowed to act on your behalf; msg.value - buyIn is forwarded to it for gas.
    function join(uint256 tableId, uint8 seat, uint256 buyIn, uint256[2] calldata pk, uint256[8] calldata pokProof, address session)
        external
        payable
        nonReentrant
    {
        Table storage t = tables[tableId];
        if (t.cfg.bigBlind == 0) revert BadConfig();
        if (seat >= t.cfg.maxPlayers || seats[tableId][seat].occupied) revert BadSeat();
        if (seatOfAddress[tableId][msg.sender] != 0) revert NotAllowed();
        if (session != address(0) && seatOfAddress[tableId][session] != 0) revert NotAllowed();
        if (buyIn < t.cfg.minBuyIn || buyIn > t.cfg.maxBuyIn || msg.value < buyIn) revert BadAmount();
        if (!BJJ.onCurve(pk[0], pk[1]) || (pk[0] == 0 && pk[1] == 1)) revert InvalidProof();
        for (uint256 s = 0; s < MAX_PLAYERS; s++) {
            Seat storage o = seats[tableId][s];
            if (o.occupied && o.pkx == pk[0] && o.pky == pk[1]) revert NotAllowed();
        }
        // PoK: d = sk*G must equal pk
        uint256[6] memory pub = [pk[0], pk[1], pk[0], pk[1], BJJ.GX, BJJ.GY];
        if (!_verifyReveal(pokProof, pub)) revert InvalidProof();

        seats[tableId][seat] = Seat({
            owner: msg.sender,
            session: session,
            pkx: pk[0],
            pky: pk[1],
            stack: uint128(buyIn),
            occupied: true,
            leaving: false,
            timeouts: 0
        });
        seatOfAddress[tableId][msg.sender] = seat + 1;
        if (session != address(0)) seatOfAddress[tableId][session] = seat + 1;
        emit PlayerJoined(tableId, seat, msg.sender, session, buyIn);

        uint256 gasMoney = msg.value - buyIn;
        if (gasMoney > 0 && session != address(0)) {
            (bool ok,) = session.call{value: gasMoney}("");
            if (!ok) pendingWithdrawals[msg.sender] += gasMoney;
        } else if (gasMoney > 0) {
            pendingWithdrawals[msg.sender] += gasMoney;
        }
    }

    /// @notice Leave now if not in a running hand, otherwise after the current hand.
    function leave(uint256 tableId) external nonReentrant {
        uint8 s = _seatOf(tableId, msg.sender);
        Hand storage h = hands[tables[tableId].handId];
        if (_handRunning(h) && _participantOf(h, s) >= 0) {
            seats[tableId][s].leaving = true;
        } else {
            _removeSeat(tableId, s);
        }
    }

    function withdraw() external nonReentrant {
        uint256 amt = pendingWithdrawals[msg.sender];
        pendingWithdrawals[msg.sender] = 0;
        (bool ok,) = msg.sender.call{value: amt}("");
        require(ok, "withdraw failed");
    }

    // ================================================================== hand lifecycle

    function startHand(uint256 tableId) external {
        Table storage t = tables[tableId];
        Hand storage prev = hands[t.handId];
        if (_handRunning(prev)) revert WrongPhase();
        _seatOf(tableId, msg.sender); // only seated players can start

        uint8[6] memory order;
        uint8 n;
        // participants in seat order starting after the button
        uint8 maxP = t.cfg.maxPlayers;
        uint8 newButton = 255;
        for (uint8 k = 1; k <= maxP; k++) {
            uint8 s = uint8((t.button + k) % maxP);
            Seat storage st = seats[tableId][s];
            if (st.occupied && !st.leaving && st.stack > 0) {
                if (newButton == 255) newButton = s;
            }
        }
        if (newButton == 255) revert NotAllowed();
        for (uint8 s = 0; s < maxP; s++) {
            Seat storage st = seats[tableId][s];
            if (st.occupied && !st.leaving && st.stack > 0) order[n++] = s;
        }
        if (n < 2) revert NotAllowed();

        uint256 id = ++handCount;
        t.handId = id;
        t.button = newButton;
        t.handsPlayed++;
        Hand storage h = hands[id];
        h.tableId = tableId;
        h.startBlock = uint64(block.number);
        h.n = n;
        h.seatOf = order;
        (uint256 ax, uint256 ay) = (0, 1);
        for (uint8 i = 0; i < n; i++) {
            if (order[i] == newButton) h.buttonIdx = i;
            Seat storage st = seats[tableId][order[i]];
            (ax, ay) = BJJ.add(ax, ay, st.pkx, st.pky);
        }
        h.pkx = ax;
        h.pky = ay;
        h.deckHash = initialDeckHash;

        // blinds
        uint8 sb = n == 2 ? h.buttonIdx : _next(h.buttonIdx, n);
        uint8 bb = _next(sb, n);
        _post(h, tableId, sb, t.cfg.smallBlind);
        _post(h, tableId, bb, t.cfg.bigBlind);
        h.currentBet = h.streetBet[sb] > h.streetBet[bb] ? h.streetBet[sb] : h.streetBet[bb];
        h.minRaise = t.cfg.bigBlind;

        emit HandStarted(tableId, id, n, order, h.buttonIdx);
        _setPhase(h, id, Phase.Shuffle);
    }

    /// @notice Shuffle + re-encrypt the deck. Participants go in order 0..n-1.
    function submitShuffle(uint256 handId, uint256[208] calldata prevDeck, uint256[208] calldata newDeck, uint256[8] calldata proof)
        external
    {
        Hand storage h = hands[handId];
        if (h.phase != Phase.Shuffle) revert WrongPhase();
        uint8 me = _participant(h, msg.sender);
        if (me != h.shuffleStep) revert NotYourTurn();
        if (keccak256(abi.encodePacked(prevDeck)) != h.deckHash) revert BadAmount();

        uint256[418] memory pub;
        for (uint256 i = 0; i < 208; i++) {
            pub[i] = newDeck[i];
            pub[210 + i] = prevDeck[i];
        }
        pub[208] = h.pkx;
        pub[209] = h.pky;
        if (!shuffleVerifier.verifyProof(
                [proof[0], proof[1]], [[proof[2], proof[3]], [proof[4], proof[5]]], [proof[6], proof[7]], pub
            )) revert InvalidProof();

        h.deckHash = keccak256(abi.encodePacked(newDeck));
        emit DeckShuffled(handId, me, newDeck);
        h.shuffleStep++;
        if (h.shuffleStep == h.n) {
            uint256 dealt = 2 * uint256(h.n) + 5;
            for (uint256 p = 0; p < dealt; p++) {
                h.c0x[p] = newDeck[p];
                h.c0y[p] = newDeck[DECK + p];
                h.c1x[p] = newDeck[2 * DECK + p];
                h.c1y[p] = newDeck[3 * DECK + p];
            }
            _setPhase(h, handId, Phase.Deal);
        } else {
            h.deadline = uint64(block.timestamp + tables[h.tableId].cfg.cryptoTimeout);
            emit PhaseChanged(handId, Phase.Shuffle, h.deadline);
        }
    }

    struct ShareSub {
        uint8 pos;
        uint256[8] envelopes; // E[4][2], one per viewer slot
        uint256[8] proof;
    }

    /// @notice Deal step. Publish your own share for your two hole cards and send private,
    /// proven shares of every opponent's hole cards to everyone except that opponent.
    function submitDeal(uint256 handId, uint256[2][2] calldata ownD, uint256[8][2] calldata ownProofs, ShareSub[] calldata subs)
        external
    {
        Hand storage h = hands[handId];
        if (h.phase != Phase.Deal) revert WrongPhase();
        uint8 me = _participant(h, msg.sender);
        if (h.dealtMask & (1 << me) != 0) revert NotAllowed();

        _acceptReveal(h, handId, me, 2 * me, ownD[0], ownProofs[0]);
        _acceptReveal(h, handId, me, 2 * me + 1, ownD[1], ownProofs[1]);

        uint8 n = h.n;
        uint256 expected = n > 2 ? 2 * (uint256(n) - 1) : 0;
        if (subs.length != expected) revert BadAmount();
        uint256 seen; // bitmask of positions covered
        for (uint256 i = 0; i < subs.length; i++) {
            uint8 pos = subs[i].pos;
            if (pos >= 2 * n || pos / 2 == me || seen & (1 << pos) != 0) revert BadAmount();
            seen |= 1 << pos;
            _verifyShare(h, handId, me, subs[i]);
        }

        h.dealtMask |= uint8(1 << me);
        if (h.dealtMask == _full(n)) {
            _startStreet(h, handId, Phase.Preflop);
        }
    }

    function _verifyShare(Hand storage h, uint256 handId, uint8 me, ShareSub calldata s) internal {
        uint8 pos = s.pos;
        uint8 owner = pos / 2;
        Seat[6] storage st = seats[h.tableId];
        uint256[21] memory pub;
        for (uint256 j = 0; j < 8; j++) pub[j] = s.envelopes[j];
        pub[8] = st[h.seatOf[me]].pkx;
        pub[9] = st[h.seatOf[me]].pky;
        pub[10] = h.c0x[pos];
        pub[11] = h.c0y[pos];
        uint256 slot;
        for (uint8 j = 0; j < h.n; j++) {
            if (j == owner || j == me) continue;
            pub[12 + 2 * slot] = st[h.seatOf[j]].pkx;
            pub[13 + 2 * slot] = st[h.seatOf[j]].pky;
            slot++;
        }
        // Pad unused slots with the first real viewer's key. NEVER a public point like G:
        // the pad would be Poseidon(sk*G = pk, ...), computable by anyone (incl. the owner).
        for (uint256 k = slot; k < VIEWERS; k++) {
            pub[12 + 2 * k] = pub[12];
            pub[13 + 2 * k] = pub[13];
        }
        pub[20] = handId * 64 + pos;
        if (!shareVerifier.verifyProof(
                [s.proof[0], s.proof[1]], [[s.proof[2], s.proof[3]], [s.proof[4], s.proof[5]]], [s.proof[6], s.proof[7]], pub
            )) revert InvalidProof();
        emit PrivateShares(handId, me, pos, s.envelopes);
    }

    /// @notice Publish decryption shares. Allowed for: your own hole cards; the cards the
    /// current reveal phase needs; or anything once you have folded (so you can leave early).
    function submitReveals(uint256 handId, uint8[] calldata positions, uint256[2][] calldata d, uint256[8][] calldata proofs)
        external
    {
        Hand storage h = hands[handId];
        if (!_handRunning(h) || h.phase == Phase.Shuffle) revert WrongPhase();
        uint8 me = _participant(h, msg.sender);
        if (positions.length != d.length || positions.length != proofs.length) revert BadAmount();
        bool folded = h.foldedMask & (1 << me) != 0;
        for (uint256 i = 0; i < positions.length; i++) {
            uint8 pos = positions[i];
            if (pos >= 2 * h.n + 5) revert BadAmount();
            bool own = pos / 2 == me && pos < 2 * h.n;
            if (!own && !folded && !_required(h, pos)) revert NotAllowed();
            _acceptReveal(h, handId, me, pos, d[i], proofs[i]);
        }
        _tryAdvanceReveal(h, handId);
    }

    /// @notice Betting action. `amount` is the total street bet to raise to (ignored for fold/check/call).
    function act(uint256 handId, Act action, uint128 amount) external {
        Hand storage h = hands[handId];
        if (!_isBetting(h.phase)) revert WrongPhase();
        uint8 me = _participant(h, msg.sender);
        if (me != h.toAct) revert NotYourTurn();
        seats[h.tableId][h.seatOf[me]].timeouts = 0;
        _act(h, handId, me, action, amount);
    }

    /// @notice Anyone can enforce a missed deadline.
    function claimTimeout(uint256 handId) external nonReentrant {
        Hand storage h = hands[handId];
        if (!_handRunning(h)) revert WrongPhase();
        if (block.timestamp <= h.deadline) revert TooEarly();

        if (_isBetting(h.phase)) {
            uint8 p = h.toAct;
            Seat storage st = seats[h.tableId][h.seatOf[p]];
            st.timeouts++;
            if (st.timeouts >= 2) st.leaving = true;
            Act a = h.streetBet[p] >= h.currentBet ? Act.CheckCall : Act.Fold;
            _act(h, handId, p, a, 0);
            return;
        }

        // crypto step missed: abort, refund, slash the offenders
        uint8 offenders;
        if (h.phase == Phase.Shuffle) {
            offenders = uint8(1 << h.shuffleStep);
        } else if (h.phase == Phase.Deal) {
            offenders = _full(h.n) & ~h.dealtMask;
        } else {
            uint256 dealt = 2 * uint256(h.n) + 5;
            for (uint8 pos = 0; pos < dealt; pos++) {
                if (_required(h, pos)) offenders |= _full(h.n) & ~h.shareMask[pos];
            }
        }
        _abort(h, handId, offenders);
    }

    // ================================================================== betting internals

    function _act(Hand storage h, uint256 handId, uint8 p, Act action, uint128 amount) internal {
        uint256 tableId = h.tableId;
        Seat storage st = seats[tableId][h.seatOf[p]];
        uint8 bit = uint8(1 << p);

        if (action == Act.Fold) {
            h.foldedMask |= bit;
            h.needsAction &= ~bit;
            emit PlayerAction(handId, p, Act.Fold, 0, h.streetBet[p]);
            if (_countBits(_full(h.n) & ~h.foldedMask) == 1) {
                _finishByFold(h, handId);
                return;
            }
        } else if (action == Act.CheckCall) {
            uint128 toCall = h.currentBet - h.streetBet[p];
            uint128 pay = toCall > st.stack ? st.stack : toCall;
            _pay(h, st, p, pay);
            h.needsAction &= ~bit;
            h.actedMask |= bit;
            emit PlayerAction(handId, p, Act.CheckCall, pay, h.streetBet[p]);
        } else {
            if (h.lockedMask & bit != 0) revert NotAllowed();
            if (amount <= h.currentBet) revert BadAmount();
            uint128 add = amount - h.streetBet[p];
            if (add > st.stack) revert BadAmount();
            bool allIn = add == st.stack;
            uint128 raiseBy = amount - h.currentBet;
            if (raiseBy < h.minRaise && !allIn) revert BadAmount();
            _pay(h, st, p, add);
            uint8 others = _full(h.n) & ~h.foldedMask & ~h.allInMask & ~bit;
            if (raiseBy >= h.minRaise) {
                h.minRaise = raiseBy;
                h.lockedMask = 0;
                h.actedMask = bit;
            } else {
                // short all-in: players who already acted may only call or fold
                h.lockedMask = h.actedMask & ~bit;
            }
            h.currentBet = amount;
            h.needsAction = others;
            emit PlayerAction(handId, p, Act.Raise, add, h.streetBet[p]);
        }

        if (h.needsAction == 0) {
            _endStreet(h, handId);
        } else {
            h.toAct = _nextIn(h.needsAction, p, h.n);
            h.deadline = uint64(block.timestamp + tables[tableId].cfg.actionTimeout);
            emit PhaseChanged(handId, h.phase, h.deadline);
        }
    }

    function _pay(Hand storage h, Seat storage st, uint8 p, uint128 amt) internal {
        st.stack -= amt;
        h.streetBet[p] += amt;
        h.contributed[p] += amt;
        if (st.stack == 0) h.allInMask |= uint8(1 << p);
    }

    function _post(Hand storage h, uint256 tableId, uint8 p, uint128 blind) internal {
        Seat storage st = seats[tableId][h.seatOf[p]];
        _pay(h, st, p, blind > st.stack ? st.stack : blind);
    }

    function _startStreet(Hand storage h, uint256 handId, Phase street) internal {
        uint8 live = _full(h.n) & ~h.foldedMask & ~h.allInMask;
        if (street != Phase.Preflop) {
            for (uint8 i = 0; i < h.n; i++) h.streetBet[i] = 0;
            h.currentBet = 0;
            h.minRaise = tables[h.tableId].cfg.bigBlind;
        }
        h.actedMask = 0;
        h.lockedMask = 0;
        h.needsAction = live;
        // nobody (or a single player who already matches) can act: betting is closed
        if (_countBits(live) == 0 || (_countBits(live) == 1 && h.streetBet[_lowestBit(live)] >= h.currentBet)) {
            h.needsAction = 0;
            _setPhase(h, handId, Phase.Showdown);
            return;
        }
        uint8 from;
        if (street == Phase.Preflop) {
            uint8 sb = h.n == 2 ? h.buttonIdx : _next(h.buttonIdx, h.n);
            from = _next(sb, h.n); // big blind; action starts after it
        } else {
            from = h.buttonIdx;
        }
        h.toAct = _nextIn(live, from, h.n);
        _setPhase(h, handId, street);
    }

    function _endStreet(Hand storage h, uint256 handId) internal {
        Phase p = h.phase;
        uint8 live = _full(h.n) & ~h.foldedMask & ~h.allInMask;
        bool closed = _countBits(live) <= 1;
        if (p == Phase.River || closed) _setPhase(h, handId, Phase.Showdown);
        else if (p == Phase.Preflop) _setPhase(h, handId, Phase.FlopReveal);
        else if (p == Phase.Flop) _setPhase(h, handId, Phase.TurnReveal);
        else _setPhase(h, handId, Phase.RiverReveal);
    }

    // ================================================================== reveal internals

    function _acceptReveal(Hand storage h, uint256 handId, uint8 me, uint256 pos, uint256[2] calldata d, uint256[8] calldata proof)
        internal
    {
        uint8 bit = uint8(1 << me);
        if (h.shareMask[pos] & bit != 0) revert NotAllowed();
        Seat storage st = seats[h.tableId][h.seatOf[me]];
        uint256[6] memory pub = [d[0], d[1], st.pkx, st.pky, h.c0x[pos], h.c0y[pos]];
        if (!_verifyReveal(proof, pub)) revert InvalidProof();
        if (h.shareMask[pos] == 0) {
            (h.dx[pos], h.dy[pos]) = (d[0], d[1]);
        } else {
            (h.dx[pos], h.dy[pos]) = BJJ.add(h.dx[pos], h.dy[pos], d[0], d[1]);
        }
        h.shareMask[pos] |= bit;
        emit ShareRevealed(handId, me, uint8(pos));
        if (h.shareMask[pos] == _full(h.n)) {
            (uint256 mx, uint256 my) = BJJ.sub(h.c1x[pos], h.c1y[pos], h.dx[pos], h.dy[pos]);
            uint8 c = cardOfX[mx];
            require(c != 0 && cardY[c - 1] == my, "not a card");
            h.card[pos] = c;
            emit CardRevealed(handId, uint8(pos), c - 1);
        }
    }

    /// @dev Positions the current reveal phase is waiting for.
    function _required(Hand storage h, uint256 pos) internal view returns (bool) {
        uint256 b = 2 * uint256(h.n);
        Phase p = h.phase;
        if (p == Phase.FlopReveal) return pos >= b && pos < b + 3;
        if (p == Phase.TurnReveal) return pos == b + 3;
        if (p == Phase.RiverReveal) return pos == b + 4;
        if (p == Phase.Showdown) {
            if (pos >= b) return pos < b + 5;
            return h.foldedMask & (1 << (pos / 2)) == 0;
        }
        return false;
    }

    function _tryAdvanceReveal(Hand storage h, uint256 handId) internal {
        Phase p = h.phase;
        if (p != Phase.FlopReveal && p != Phase.TurnReveal && p != Phase.RiverReveal && p != Phase.Showdown) return;
        uint256 dealt = 2 * uint256(h.n) + 5;
        for (uint256 pos = 0; pos < dealt; pos++) {
            if (_required(h, pos) && h.card[pos] == 0) return;
        }
        if (p == Phase.FlopReveal) _startStreet(h, handId, Phase.Flop);
        else if (p == Phase.TurnReveal) _startStreet(h, handId, Phase.Turn);
        else if (p == Phase.RiverReveal) _startStreet(h, handId, Phase.River);
        else _showdown(h, handId);
    }

    // ================================================================== settlement

    function _showdown(Hand storage h, uint256 handId) internal {
        uint8 n = h.n;
        uint256 b = 2 * uint256(n);
        uint256[6] memory score;
        uint8 inHand = _full(n) & ~h.foldedMask;
        for (uint8 i = 0; i < n; i++) {
            if (inHand & (1 << i) == 0) continue;
            uint8[7] memory cards;
            cards[0] = h.card[2 * i] - 1;
            cards[1] = h.card[2 * i + 1] - 1;
            for (uint256 j = 0; j < 5; j++) cards[2 + j] = h.card[b + j] - 1;
            score[i] = HandEvaluator.evaluate(cards) + 1; // +1 so 0 means "not eligible"
        }
        _distribute(h, handId, score);
    }

    /// @dev Side pots: slice contributions by distinct levels, best eligible hand(s) win each slice.
    function _distribute(Hand storage h, uint256 handId, uint256[6] memory score) internal {
        uint8 n = h.n;
        uint128[6] memory won;
        uint128 prev = 0;
        while (true) {
            uint128 level = type(uint128).max;
            for (uint8 i = 0; i < n; i++) {
                if (h.contributed[i] > prev && h.contributed[i] < level) level = h.contributed[i];
            }
            if (level == type(uint128).max) break;
            uint128 slice;
            for (uint8 i = 0; i < n; i++) {
                uint128 c = h.contributed[i];
                uint128 hi = c < level ? c : level;
                uint128 lo = c < prev ? c : prev;
                slice += hi - lo;
            }
            // eligible = still in the hand and contributed at least `level`.
            // The largest contributor can never have folded (you only fold facing a bigger
            // bet), so every slice has at least one eligible hand.
            uint256 best;
            for (uint8 i = 0; i < n; i++) {
                if (h.contributed[i] >= level && score[i] > best) best = score[i];
            }
            require(best > 0, "no eligible hand");
            uint8 winners;
            for (uint8 i = 0; i < n; i++) {
                if (score[i] == best && h.contributed[i] >= level) winners++;
            }
            uint128 each = slice / winners;
            uint128 rem = slice - each * winners;
            // odd chips go to the first winner left of the button
            for (uint8 k = 1; k <= n; k++) {
                uint8 i = uint8((h.buttonIdx + k) % n);
                if (score[i] == best && h.contributed[i] >= level) {
                    won[i] += each + rem;
                    rem = 0;
                }
            }
            prev = level;
        }
        _settle(h, handId, won, score);
    }

    function _finishByFold(Hand storage h, uint256 handId) internal {
        uint8 winner = _lowestBit(_full(h.n) & ~h.foldedMask);
        uint128[6] memory won;
        uint128 pot;
        for (uint8 i = 0; i < h.n; i++) pot += h.contributed[i];
        won[winner] = pot;
        uint256[6] memory score;
        _settle(h, handId, won, score);
    }

    function _settle(Hand storage h, uint256 handId, uint128[6] memory won, uint256[6] memory score) internal {
        uint256 tableId = h.tableId;
        for (uint8 i = 0; i < h.n; i++) {
            if (won[i] > 0) {
                seats[tableId][h.seatOf[i]].stack += won[i];
                emit Payout(handId, i, won[i], score[i] == 0 ? 0 : score[i] - 1);
            }
        }
        _complete(h, handId);
    }

    function _abort(Hand storage h, uint256 handId, uint8 offenders) internal {
        uint256 tableId = h.tableId;
        uint8 n = h.n;
        uint8 honest = _full(n) & ~offenders;
        if (honest == 0) offenders = 0; // nobody honest: plain refund, no penalties
        // Honest players get their bets back. Offenders forfeit everything they put in this hand
        // PLUS up to 10 big blinds, so stalling a hand you're losing is never cheaper than folding.
        uint128 penalty = tables[tableId].cfg.bigBlind * 10;
        uint128 pool;
        for (uint8 i = 0; i < n; i++) {
            Seat storage st = seats[tableId][h.seatOf[i]];
            if (offenders & (1 << i) == 0) {
                st.stack += h.contributed[i]; // honest (or everyone, if nobody was honest)
            } else {
                uint128 take = st.stack < penalty ? st.stack : penalty;
                st.stack -= take;
                pool += take + h.contributed[i];
                st.leaving = true;
            }
            h.contributed[i] = 0;
        }
        uint8 cnt = _countBits(honest);
        if (cnt > 0) {
            uint128 each = pool / cnt;
            uint128 rem = pool - each * cnt;
            for (uint8 i = 0; i < n; i++) {
                if (honest & (1 << i) == 0) continue;
                seats[tableId][h.seatOf[i]].stack += each + rem;
                rem = 0;
            }
        }
        emit HandAborted(handId, offenders, penalty);
        _complete(h, handId);
    }

    function _complete(Hand storage h, uint256 handId) internal {
        h.phase = Phase.Complete;
        h.needsAction = 0;
        emit PhaseChanged(handId, Phase.Complete, 0);
        uint256 tableId = h.tableId;
        for (uint8 s = 0; s < MAX_PLAYERS; s++) {
            Seat storage st = seats[tableId][s];
            if (st.occupied && (st.leaving || st.stack == 0)) _removeSeat(tableId, s);
        }
        emit HandComplete(tableId, handId);
    }

    function _removeSeat(uint256 tableId, uint8 s) internal {
        Seat storage st = seats[tableId][s];
        address owner = st.owner;
        uint256 amt = st.stack;
        delete seatOfAddress[tableId][owner];
        if (st.session != address(0)) delete seatOfAddress[tableId][st.session];
        delete seats[tableId][s];
        emit PlayerLeft(tableId, s, owner, amt);
        if (amt > 0) {
            (bool ok,) = owner.call{value: amt, gas: 50_000}("");
            if (!ok) pendingWithdrawals[owner] += amt;
        }
    }

    // ================================================================== helpers

    function _setPhase(Hand storage h, uint256 handId, Phase p) internal {
        h.phase = p;
        TableConfig storage cfg = tables[h.tableId].cfg;
        h.deadline = uint64(block.timestamp + (_isBetting(p) ? cfg.actionTimeout : cfg.cryptoTimeout));
        emit PhaseChanged(handId, p, h.deadline);
        if (p == Phase.FlopReveal || p == Phase.TurnReveal || p == Phase.RiverReveal || p == Phase.Showdown) {
            // folded players may have published everything already
            _tryAdvanceReveal(h, handId);
        }
    }

    function _verifyReveal(uint256[8] calldata proof, uint256[6] memory pub) internal view returns (bool) {
        return revealVerifier.verifyProof(
            [proof[0], proof[1]], [[proof[2], proof[3]], [proof[4], proof[5]]], [proof[6], proof[7]], pub
        );
    }

    function _isBetting(Phase p) internal pure returns (bool) {
        return p == Phase.Preflop || p == Phase.Flop || p == Phase.Turn || p == Phase.River;
    }

    function _handRunning(Hand storage h) internal view returns (bool) {
        return h.phase != Phase.None && h.phase != Phase.Complete;
    }

    function _seatOf(uint256 tableId, address a) internal view returns (uint8) {
        uint8 s = seatOfAddress[tableId][a];
        if (s == 0) revert NotSeated();
        return s - 1;
    }

    function _participantOf(Hand storage h, uint8 seat) internal view returns (int8) {
        for (uint8 i = 0; i < h.n; i++) if (h.seatOf[i] == seat) return int8(i);
        return -1;
    }

    function _participant(Hand storage h, address a) internal view returns (uint8) {
        int8 p = _participantOf(h, _seatOf(h.tableId, a));
        if (p < 0) revert NotSeated();
        return uint8(p);
    }

    function _full(uint8 n) internal pure returns (uint8) {
        return uint8((1 << n) - 1);
    }

    function _next(uint8 i, uint8 n) internal pure returns (uint8) {
        return (i + 1) % n;
    }

    /// @dev First participant in `mask` strictly after `from` (circular).
    function _nextIn(uint8 mask, uint8 from, uint8 n) internal pure returns (uint8) {
        for (uint8 k = 1; k <= n; k++) {
            uint8 i = (from + k) % n;
            if (mask & (1 << i) != 0) return i;
        }
        return from;
    }

    function _countBits(uint8 m) internal pure returns (uint8 c) {
        while (m != 0) {
            c += m & 1;
            m >>= 1;
        }
    }

    function _lowestBit(uint8 m) internal pure returns (uint8 i) {
        while (m & 1 == 0) {
            m >>= 1;
            i++;
        }
    }

    // ================================================================== views

    function getTable(uint256 tableId) external view returns (Table memory t, Seat[6] memory s) {
        t = tables[tableId];
        s = seats[tableId];
    }

    struct HandView {
        uint256 tableId;
        Phase phase;
        uint8 n;
        uint8 buttonIdx;
        uint8 shuffleStep;
        uint8 toAct;
        uint8 dealtMask;
        uint8 foldedMask;
        uint8 allInMask;
        uint8 needsAction;
        uint8 lockedMask;
        uint64 deadline;
        uint64 startBlock;
        uint128 currentBet;
        uint128 minRaise;
        uint256 pkx;
        uint256 pky;
        uint8[6] seatOf;
        uint128[6] streetBet;
        uint128[6] contributed;
        uint8[17] shareMask;
        uint8[17] card;
    }

    function getHand(uint256 handId) external view returns (HandView memory v) {
        Hand storage h = hands[handId];
        v.tableId = h.tableId;
        v.phase = h.phase;
        v.n = h.n;
        v.buttonIdx = h.buttonIdx;
        v.shuffleStep = h.shuffleStep;
        v.toAct = h.toAct;
        v.dealtMask = h.dealtMask;
        v.foldedMask = h.foldedMask;
        v.allInMask = h.allInMask;
        v.needsAction = h.needsAction;
        v.lockedMask = h.lockedMask;
        v.deadline = h.deadline;
        v.startBlock = h.startBlock;
        v.currentBet = h.currentBet;
        v.minRaise = h.minRaise;
        v.pkx = h.pkx;
        v.pky = h.pky;
        v.seatOf = h.seatOf;
        v.streetBet = h.streetBet;
        v.contributed = h.contributed;
        v.shareMask = h.shareMask;
        v.card = h.card;
    }

    /// @notice Ciphertexts and public share sums of the dealt cards (positions 0..2n+4).
    function getCiphers(uint256 handId)
        external
        view
        returns (
            uint256[17] memory c0x,
            uint256[17] memory c0y,
            uint256[17] memory c1x,
            uint256[17] memory c1y,
            uint256[17] memory dx,
            uint256[17] memory dy
        )
    {
        Hand storage h = hands[handId];
        return (h.c0x, h.c0y, h.c1x, h.c1y, h.dx, h.dy);
    }
}
