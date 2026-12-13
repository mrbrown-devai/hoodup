// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.24;

import {FHE, euint8, euint64, euint128, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title Hood Up
/// @notice A marsh crossing with minesweeper logic where the mines (Watchers) are encrypted onchain.
/// @dev A marsh is a honeycomb of pads, pad = row * cols + col, odd rows hold one pad less and sit half a pad to
///      the right. One marsh fits in a euint128 bitmask.
///      Encrypted: the Watcher mask, the stake, balances and season scores.
///      Public: the marsh shape, the special pads, the rules below, and one number per opened pad.
contract HoodUp is ZamaEthereumConfig {
    // ---------------------------------------------------------------- rules (public, fixed)

    /// @notice The three marshes. Everything a player can win or lose is decided by these numbers.
    struct Mode {
        uint8 cols;
        uint8 rows;
        uint8 density; // 0: 1 pad in 8 holds a Watcher, 1: 3 in 16, 2: 1 in 4
        bool startShield;
        uint8 shards; // key shards hidden in plain sight: each one raises what FROG Mark 1 pays
        uint8 sancts; // ZFROG sanctuaries: opening one gives a shield
        uint16 bankStep; // banking pays 1.00 + bankStep per opened pad (hundredths) ...
        uint16 bankCap; // ... capped here
        uint16 goalMult; // FROG Mark 1 pays half of this with no shard, all of it with every shard
    }

    uint8 public constant MODES = 3;
    uint64 public constant FAUCET_AMOUNT = 1000; // free mosquitos per player, once. In-game points, no monetary value.
    uint64 public constant MIN_STAKE = 10;
    uint64 public constant DAILY_FLOOR = 100; // a player who starts a day with less is brought back up to this
    uint32 public constant FREE_RUNS = 1; // runs a player gets before a run costs `runPrice`
    uint64 public constant MAX_STAKE = 500;
    /// @notice A hop left without its result for this long can be forfeited by anyone, so no run stays stuck.
    uint256 public constant PENDING_TIMEOUT = 10 minutes;

    /// @notice Runs per player per day, extra runs for sharing that day, and runs banked for each friend brought in.
    uint8 public constant DAILY_GAMES = 5;
    uint8 public constant SHARE_BONUS = 2;
    uint8 public constant REFERRAL_BONUS = 1; // free games for the player who invited, once the friend pays for a run
    uint32 public constant LESSON_XP = 50; // Pond XP for a right answer at a sanctuary
    uint8 public constant REFERRAL_CAP = 10; // rewarded friends per player, for the whole season

    function mode(uint8 m) public pure returns (Mode memory) {
        if (m == 0) return Mode(7, 8, 0, true, 1, 2, 10, 180, 400); // Tadpole
        if (m == 1) return Mode(9, 10, 1, false, 2, 3, 20, 360, 800); // Hood
        if (m == 2) return Mode(9, 12, 2, false, 3, 3, 40, 720, 1600); // Cypherpunk
        revert BadMode();
    }

    // ---------------------------------------------------------------- state

    enum Status {
        None,
        Active, // waiting for the player's next move
        Pending, // a hop is waiting for its decrypted result
        Busted, // landed on a Watcher without a shield
        Banked, // cashed out before the far shore
        Arrived // plugged into FROG Mark 1
    }

    struct Run {
        address player;
        Status status;
        uint8 mode;
        bool shield;
        uint8 pendingPad;
        uint8 opened; // safe pads opened so far
        uint8 risked; // of those, pads that could have held a Watcher: only these raise the bank multiplier
        uint8 shards; // key shards collected
        uint64 lastMove; // time of the last seal or hop
        uint128 openedMask; // public: pads opened safely
        uint128 knownWatchers; // public: Watchers exposed by a shield or by the final hop
        uint128 sanctMask; // public: ZFROG sanctuaries of this marsh
        uint128 shardMask; // public: key shards of this marsh
        uint256 counts0; // public: 3 bits per pad, the number shown on each opened pad (pads 0 to 63)
        uint256 counts1; // pads 64 to 127
        euint128 marsh; // encrypted Watcher mask, public only after the run ends
        euint64 stake; // encrypted stake
        euint8 pending; // encrypted result of the hop in flight: bit 0 = Watcher, bits 1 to 3 = count
        bool marshPublished;
        uint128 marshClear; // the decrypted mask, once proven onchain
        uint64 stakeClear; // the stake, once proven onchain. Hidden while the run is being played.
        uint128 lessonMask; // sanctuaries whose question has been answered
    }

    /// @notice The public face of a player: what the Season 1 ladder shows. Mosquito scores are not here, they stay
    ///         encrypted until the season closes.
    struct Profile {
        string name;
        string handle; // optional X handle, not verified
        address referrer;
        uint32 runs;
        uint32 arrivals; // runs that reached FROG Mark 1
        uint32 xp; // public Pond XP: pads opened and marshes crossed
        uint32 bonusGames; // free games banked from referrals: no payment, no daily slot, usable any day
        uint8 referrals; // friends already rewarded
        uint32 day; // the day `usedToday` and `shared` refer to
        uint8 usedToday;
        bool shared;
        uint64 staked; // public once a finished run is settled: mosquitos staked
        uint64 banked; // public once a finished run is settled: mosquitos paid out
        bool paid; // has paid for a run at least once. This is what rewards the player who invited them.
    }

    struct Geometry {
        uint128 board; // pads that exist
        uint128 shore; // first row: always safe
        uint128 goals; // three pads of the last row: always safe, FROG Mark 1 plugs in from here
        uint128 inner; // rows where special pads may sit
    }

    address public immutable owner;
    uint256 public runCount;
    bool public seasonClosed;
    /// @notice Price of a run in the chain's own coin (test ETH on Sepolia), once the free runs are used.
    uint256 public runPrice = 0.001 ether;

    mapping(uint8 => Geometry) public geometry;
    mapping(uint256 => Run) private _runs;
    mapping(address => uint256) public activeRun;
    mapping(address => bool) public claimed;
    mapping(address => euint64) private _balance;
    mapping(address => euint64) private _score;
    address[] public players;
    mapping(address => Profile) private _profiles;
    mapping(bytes32 => address) private _nameOwner;

    event Claimed(address indexed player);
    event Registered(address indexed player, string name, string handle, address indexed referrer);
    event Shared(address indexed player, uint32 day);
    event ReferralRewarded(address indexed referrer, address indexed friend);
    event Sealed(uint256 indexed runId, address indexed player, uint8 mode, uint128 sanctMask, uint128 shardMask);
    event Hopped(uint256 indexed runId, uint8 pad, bytes32 handle);
    event Resolved(uint256 indexed runId, uint8 pad, bool watcher, uint8 count, bool shieldUsed);
    event Ended(uint256 indexed runId, Status status, bytes32 marshHandle);
    event Settled(uint256 indexed runId, address indexed player, uint64 stake, uint64 payout);
    event RunPriceSet(uint256 price);
    event Lesson(uint256 indexed runId, address indexed player);
    event MarshPublished(uint256 indexed runId, uint128 marsh);
    event SeasonClosed(uint256 players);
    event Forfeited(uint256 indexed runId, address indexed by);

    error AlreadyClaimed();
    error RunInProgress();
    error NotYourRun();
    error WrongStatus();
    error BadPad();
    error BadMode();
    error NotOnGoal();
    error NothingOpened();
    error NotOwner();
    error SeasonIsClosed();
    error AlreadyPublished();
    error NoProfile();
    error BadName();
    error NameTaken();
    error DailyLimit();
    error AlreadyShared();
    error NoContracts();
    error TooEarly();
    error SeasonStillOpen();
    error PaymentRequired();
    error TransferFailed();

    constructor() {
        owner = msg.sender;
        for (uint8 m = 0; m < MODES; m++) {
            Mode memory md = mode(m);
            Geometry storage g = geometry[m];
            uint8 mid = (md.cols - 1) / 2;
            for (uint8 r = 0; r < md.rows; r++) {
                for (uint8 c = 0; c < md.cols; c++) {
                    uint128 bit = _bit(md, int8(r), int8(c));
                    if (bit == 0) continue;
                    g.board |= bit;
                    if (r == 0) g.shore |= bit;
                    else if (r == md.rows - 1) {
                        if (c + 1 >= mid && c <= mid + 1) g.goals |= bit;
                    } else g.inner |= bit;
                }
            }
        }
    }

    // ---------------------------------------------------------------- profiles, daily runs, referrals

    /// @notice Choose the name the ladder shows, and optionally an X handle. Needed before a first run.
    /// @param name 3 to 16 characters: letters, digits, underscore. Unique, whatever the case.
    /// @param handle X handle without the @, up to 15 characters, or empty. It is not verified.
    /// @param referrer the player who invited you, or zero. Only counts before your first run.
    function register(string calldata name, string calldata handle, address referrer) external {
        address player = msg.sender;
        Profile storage p = _profiles[player];
        bytes32 key = _nameKey(name, 3, 16);
        address holder = _nameOwner[key];
        if (holder != address(0) && holder != player) revert NameTaken();
        if (bytes(p.name).length != 0) delete _nameOwner[_nameKey(p.name, 3, 16)];
        else players.push(player);
        _nameOwner[key] = player;
        p.name = name;
        _nameKey(handle, 0, 15);
        p.handle = handle;
        if (
            referrer != address(0) &&
            referrer != player &&
            p.referrer == address(0) &&
            p.arrivals == 0 &&
            bytes(_profiles[referrer].name).length != 0
        ) p.referrer = referrer;
        emit Registered(player, name, handle, p.referrer);
    }

    /// @notice Sharing a result unlocks SHARE_BONUS extra runs for the day. Once per day, on the honour system.
    function shareBonus() external {
        address player = msg.sender;
        Profile storage p = _profiles[player];
        if (bytes(p.name).length == 0) revert NoProfile();
        _rollDay(p);
        if (p.shared) revert AlreadyShared();
        p.shared = true;
        emit Shared(player, p.day);
    }

    function profileOf(address player) external view returns (Profile memory) {
        return _profiles[player];
    }

    function ownerOfName(string calldata name) external view returns (address) {
        return _nameOwner[_nameKey(name, 3, 16)];
    }

    /// @notice Runs the player can still start today, banked referral runs included.
    function gamesLeft(address player) public view returns (uint32) {
        Profile storage p = _profiles[player];
        bool today = p.day == uint32(block.timestamp / 1 days);
        uint32 allowance = DAILY_GAMES + (today && p.shared ? SHARE_BONUS : 0);
        uint32 used = today ? p.usedToday : 0;
        return (allowance > used ? allowance - used : 0) + p.bonusGames;
    }

    struct Entry {
        address player;
        string name;
        string handle;
        uint32 runs;
        uint32 arrivals;
        uint32 xp;
        uint64 staked;
        uint64 banked;
    }

    /// @notice A page of the public ladder, in order of arrival. Sort it by xp off chain.
    function ladder(uint256 from, uint256 count) external view returns (Entry[] memory page) {
        uint256 n = players.length;
        if (from > n) from = n;
        if (count > n - from) count = n - from;
        page = new Entry[](count);
        for (uint256 i = 0; i < count; i++) {
            address a = players[from + i];
            Profile storage p = _profiles[a];
            page[i] = Entry(a, p.name, p.handle, p.runs, p.arrivals, p.xp, p.staked, p.banked);
        }
    }

    /// @dev Takes the player's place for a run: the free first run, a paid run, or a free game earned by inviting.
    function _enter(Profile storage p, address player) private returns (bool newDay) {
        newDay = p.day != uint32(block.timestamp / 1 days);
        _rollDay(p);
        // The first run is on the house. After that a run is paid for, and the payment stays in the game, unless
        // the player spends a free game earned by inviting a friend.
        bool onTheHouse = p.runs < FREE_RUNS;
        if (!onTheHouse && msg.value < runPrice) {
            if (p.bonusGames == 0) revert PaymentRequired();
            p.bonusGames -= 1;
        } else {
            if (p.usedToday >= DAILY_GAMES + (p.shared ? SHARE_BONUS : 0)) revert DailyLimit();
            p.usedToday += 1;
            if (!onTheHouse && !p.paid) {
                // Paying for a first run is what counts as "a friend joined": a fake friend costs as much as the
                // free game it would earn, so inviting yourself gains nothing.
                p.paid = true;
                if (p.referrer != address(0)) {
                    Profile storage ref = _profiles[p.referrer];
                    if (ref.referrals < REFERRAL_CAP) {
                        ref.referrals += 1;
                        ref.bonusGames += REFERRAL_BONUS;
                        emit ReferralRewarded(p.referrer, player);
                    }
                }
            }
        }
    }

    function _rollDay(Profile storage p) private {
        uint32 today = uint32(block.timestamp / 1 days);
        if (p.day != today) {
            p.day = today;
            p.usedToday = 0;
            p.shared = false;
        }
    }

    /// @dev Checks length and characters (letters, digits, underscore) and returns the lower-case hash.
    function _nameKey(string memory text, uint256 min, uint256 max) private pure returns (bytes32) {
        bytes memory b = bytes(text);
        if (b.length < min || b.length > max) revert BadName();
        bytes memory lower = new bytes(b.length);
        for (uint256 i = 0; i < b.length; i++) {
            uint8 ch = uint8(b[i]);
            bool ok = (ch >= 48 && ch <= 57) || (ch >= 65 && ch <= 90) || (ch >= 97 && ch <= 122) || ch == 95;
            if (!ok) revert BadName();
            lower[i] = bytes1(ch >= 65 && ch <= 90 ? ch + 32 : ch);
        }
        return keccak256(lower);
    }

    // ---------------------------------------------------------------- mosquitos

    /// @notice Claim the free starting mosquitos. Once per registered player. `seal` does it for you on a first run.
    function claim() external {
        address player = msg.sender;
        if (bytes(_profiles[player].name).length == 0) revert NoProfile();
        if (claimed[player]) revert AlreadyClaimed();
        _firstClaim(player);
    }

    /// @notice Encrypted mosquito balance. Only the player can decrypt it.
    function balanceOf(address player) external view returns (euint64) {
        return _balance[player];
    }

    /// @notice Encrypted Season 1 score. Only the player can decrypt it until the season closes.
    function scoreOf(address player) external view returns (euint64) {
        return _score[player];
    }

    // ---------------------------------------------------------------- a run

    /// @notice Pick a marsh, seal a stake and draw the Watchers. They are fixed here, before the first hop.
    /// @param m the marsh: 0 Tadpole, 1 Hood, 2 Cypherpunk.
    /// @param encStake encrypted stake in mosquitos. Clamped to MIN_STAKE, MAX_STAKE and the balance.
    function seal(
        uint8 m,
        externalEuint64 encStake,
        bytes calldata inputProof
    ) external payable returns (uint256 runId) {
        if (seasonClosed) revert SeasonIsClosed();
        // A contract could preview the public layout and revert until it likes it. Plain accounts cannot.
        if (msg.sender != tx.origin) revert NoContracts();
        Mode memory md = mode(m);
        address player = msg.sender;
        Profile storage p = _profiles[player];
        if (bytes(p.name).length == 0) revert NoProfile();
        if (activeRun[player] != 0) revert RunInProgress();
        bool newDay = _enter(p, player);
        if (!claimed[player]) _firstClaim(player);
        // Nobody is locked out for the season: the first run of a day starts with at least DAILY_FLOOR mosquitos.
        else if (newDay) _setBalance(player, FHE.max(_balance[player], DAILY_FLOOR));

        euint64 stake = FHE.fromExternal(encStake, inputProof);
        stake = FHE.min(FHE.max(stake, MIN_STAKE), MAX_STAKE);
        stake = FHE.min(stake, _balance[player]);
        _setBalance(player, FHE.sub(_balance[player], stake));

        runId = ++runCount;
        Run storage r = _runs[runId];
        Geometry memory g = geometry[m];
        (r.sanctMask, r.shardMask) = _layout(md, g, runId, player);

        // Random words combined bit by bit: AND halves the odds of a Watcher on a pad, OR raises them.
        euint128 marsh = FHE.and(FHE.randEuint128(), FHE.randEuint128()); // 1 in 4
        if (md.density == 0) marsh = FHE.and(marsh, FHE.randEuint128()); // 1 in 8
        if (md.density == 1) marsh = FHE.and(marsh, FHE.or(FHE.randEuint128(), FHE.randEuint128())); // 3 in 16
        marsh = FHE.and(marsh, g.board & ~(g.shore | g.goals | r.sanctMask | r.shardMask));

        r.player = player;
        r.status = Status.Active;
        r.mode = m;
        r.shield = md.startShield;
        r.lastMove = uint64(block.timestamp);
        r.marsh = marsh;
        r.stake = stake;
        FHE.allowThis(marsh);
        FHE.allowThis(stake);
        FHE.allow(stake, player);

        activeRun[player] = runId;
        emit Sealed(runId, player, m, r.sanctMask, r.shardMask);
    }

    /// @notice Hop onto a pad. The contract computes, on ciphertext, whether it holds a Watcher and how many
    ///         Watchers touch it, and marks only that small result for public decryption.
    function hop(uint8 pad) external {
        uint256 runId = activeRun[msg.sender];
        Run storage r = _runs[runId];
        if (runId == 0) revert NotYourRun();
        if (r.status != Status.Active) revert WrongStatus();
        if (!canHop(runId, pad)) revert BadPad();

        euint128 result = FHE.and(FHE.shr(r.marsh, pad), 1);
        uint128 around = neighbors(r.mode, pad);
        euint128 count = FHE.asEuint128(0);
        for (uint8 j = 0; j < 128; j++) {
            if (around >> j == 0) break;
            if ((around >> j) & 1 == 1) count = FHE.add(count, FHE.and(FHE.shr(r.marsh, j), 1));
        }
        // On a Watcher the count stays hidden: a shield must not double as a free scan of the pads around it.
        count = FHE.select(FHE.ne(result, 0), FHE.asEuint128(0), count);
        result = FHE.add(result, FHE.shl(count, 1));

        r.pending = FHE.asEuint8(result);
        r.pendingPad = pad;
        r.status = Status.Pending;
        r.lastMove = uint64(block.timestamp);
        FHE.allowThis(r.pending);
        FHE.makePubliclyDecryptable(r.pending);
        emit Hopped(runId, pad, FHE.toBytes32(r.pending));
    }

    /// @notice Deliver the decrypted result of the pending hop. Anyone can call it: the KMS signatures are checked
    ///         onchain, so a forged result is rejected.
    function resolve(uint256 runId, bytes calldata cleartexts, bytes calldata decryptionProof) external {
        Run storage r = _runs[runId];
        if (r.status != Status.Pending) revert WrongStatus();

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(r.pending);
        FHE.checkSignatures(handles, cleartexts, decryptionProof);

        uint8 value = abi.decode(cleartexts, (uint8));
        bool watcher = value & 1 == 1;
        uint8 count = value >> 1;
        uint8 pad = r.pendingPad;
        uint128 bit = uint128(1) << pad;
        bool shieldUsed;

        if (watcher) {
            r.knownWatchers |= bit;
            if (r.shield) {
                r.shield = false;
                r.status = Status.Active;
                shieldUsed = true;
            } else {
                _end(runId, Status.Busted);
            }
        } else {
            r.opened += 1;
            r.openedMask |= bit;
            Geometry storage g = geometry[r.mode];
            if ((g.shore | g.goals | r.sanctMask | r.shardMask) & bit == 0) r.risked += 1;
            if (pad < 64) r.counts0 |= uint256(count) << (3 * uint256(pad));
            else r.counts1 |= uint256(count) << (3 * uint256(pad - 64));
            if (r.sanctMask & bit != 0) r.shield = true;
            if (r.shardMask & bit != 0) r.shards += 1;
            r.status = Status.Active;
        }
        emit Resolved(runId, pad, watcher, count, shieldUsed);
    }

    /// @notice Cash out before the far shore. Pays stake x bankMultiplier, privately.
    function bank() external {
        uint256 runId = activeRun[msg.sender];
        Run storage r = _runs[runId];
        if (runId == 0) revert NotYourRun();
        if (r.status != Status.Active) revert WrongStatus();
        if (r.opened == 0) revert NothingOpened();
        _pay(r, bankMultiplier(r.mode, r.risked));
        _end(runId, Status.Banked);
    }

    /// @notice Plug into FROG Mark 1 from a goal pad. Pays stake x goalMultiplier, privately.
    function plugIn() external {
        uint256 runId = activeRun[msg.sender];
        Run storage r = _runs[runId];
        if (runId == 0) revert NotYourRun();
        if (r.status != Status.Active) revert WrongStatus();
        if (r.openedMask & geometry[r.mode].goals == 0) revert NotOnGoal();
        _pay(r, goalMultiplier(r.mode, r.shards));
        _end(runId, Status.Arrived);
    }

    /// @notice Give up a run: the stake is lost and the marsh opens. The player can do it at any time. Anyone can do
    ///         it for a hop whose result never arrived, so a lost decryption cannot lock a player out forever.
    function forfeit(uint256 runId) external {
        Run storage r = _runs[runId];
        if (r.status != Status.Active && r.status != Status.Pending) revert WrongStatus();
        if (msg.sender != r.player) {
            if (r.status != Status.Pending) revert NotYourRun();
            if (block.timestamp < r.lastMove + PENDING_TIMEOUT) revert TooEarly();
        }
        emit Forfeited(runId, msg.sender);
        _end(runId, Status.Busted);
    }

    // ---------------------------------------------------------------- verification

    /// @notice After a run ends its marsh is publicly decryptable. Anyone can post the decrypted mask with its proof,
    ///         which stores it onchain so `verifyRun` can recheck every number.
    function publishMarsh(uint256 runId, bytes calldata cleartexts, bytes calldata decryptionProof) external {
        Run storage r = _runs[runId];
        if (uint8(r.status) < uint8(Status.Busted)) revert WrongStatus();
        if (r.marshPublished) revert AlreadyPublished();

        bytes32[] memory handles = new bytes32[](2);
        handles[0] = FHE.toBytes32(r.marsh);
        handles[1] = FHE.toBytes32(r.stake);
        FHE.checkSignatures(handles, cleartexts, decryptionProof);

        (uint128 marshClear, uint64 stake) = abi.decode(cleartexts, (uint128, uint64));
        r.marshClear = marshClear;
        r.stakeClear = stake;
        r.marshPublished = true;
        emit MarshPublished(runId, marshClear);

        // Settle the public ladder with the proven stake: what was staked, what was paid, and Pond XP, which a
        // run with nothing at stake does not earn.
        uint64 payout = 0;
        if (r.status == Status.Banked) payout = (stake * bankMultiplier(r.mode, r.risked)) / 100;
        if (r.status == Status.Arrived) payout = (stake * goalMultiplier(r.mode, r.shards)) / 100;
        Profile storage p = _profiles[r.player];
        p.staked += stake;
        p.banked += payout;
        if (stake > 0 && r.status != Status.Busted) {
            // 5 to 10 points for each pad that could have held a Watcher, by marsh, plus a bonus for crossing.
            p.xp += uint32(r.risked) * (r.mode == 0 ? 5 : r.mode == 1 ? 7 : 10);
            if (r.status == Status.Arrived) p.xp += r.mode == 0 ? 50 : r.mode == 1 ? 150 : 300;
        }
        emit Settled(runId, r.player, stake, payout);
    }

    /// @notice Recompute the whole run from the revealed marsh. True when the safe pads were respected, every opened
    ///         pad was really safe, every number shown was right and every exposed Watcher was really there.
    function verifyRun(uint256 runId) external view returns (bool) {
        Run storage r = _runs[runId];
        if (!r.marshPublished) return false;
        uint128 marsh = r.marshClear;
        Geometry memory g = geometry[r.mode];
        if (marsh & ~g.board != 0) return false;
        if (marsh & (g.shore | g.goals | r.sanctMask | r.shardMask) != 0) return false;
        if (marsh & r.openedMask != 0) return false;
        if (r.knownWatchers & ~marsh != 0) return false;
        for (uint8 pad = 0; pad < 128; pad++) {
            if (r.openedMask >> pad == 0) break;
            if ((r.openedMask >> pad) & 1 == 0) continue;
            if (shownCount(runId, pad) != _popcount(marsh & neighbors(r.mode, pad))) return false;
        }
        return true;
    }

    // ---------------------------------------------------------------- season

    /// @notice Close Season 1: no new runs. Scores are then opened in pages with `revealScores`.
    /// @notice A right answer to the question asked at a sanctuary earns Pond XP, once per sanctuary reached.
    ///         The answer is graded by the game page, not here: a contract cannot check an answer without
    ///         publishing it. Pond XP does not rank the ladder, so there is nothing to win by lying.
    function lesson(uint256 runId, bool right) external {
        Run storage r = _runs[runId];
        if (r.player != msg.sender) revert NotYourRun();
        uint128 waiting = r.openedMask & r.sanctMask & ~r.lessonMask;
        if (waiting == 0) revert NothingOpened();
        r.lessonMask |= waiting & (~waiting + 1);
        if (right) {
            _profiles[msg.sender].xp += LESSON_XP;
            emit Lesson(runId, msg.sender);
        }
    }

    function setRunPrice(uint256 price) external {
        if (msg.sender != owner) revert NotOwner();
        runPrice = price;
        emit RunPriceSet(price);
    }

    /// @notice Sends what players paid for their runs to the owner, the wallet that pays the gas of newcomers.
    function withdraw() external {
        if (msg.sender != owner) revert NotOwner();
        (bool ok, ) = owner.call{value: address(this).balance}("");
        if (!ok) revert TransferFailed();
    }

    function closeSeason() external {
        if (msg.sender != owner) revert NotOwner();
        seasonClosed = true;
        emit SeasonClosed(players.length);
    }

    /// @notice Once the season is closed, anyone can make a page of scores publicly decryptable. Paged so that no
    ///         number of players can make the reveal too big for one transaction.
    function revealScores(uint256 from, uint256 to) external {
        if (!seasonClosed) revert SeasonStillOpen();
        if (to > players.length) to = players.length;
        for (uint256 i = from; i < to; i++) {
            euint64 sc = _score[players[i]];
            if (FHE.isInitialized(sc)) FHE.makePubliclyDecryptable(sc);
        }
    }

    function playerCount() external view returns (uint256) {
        return players.length;
    }

    // ---------------------------------------------------------------- public views and pure rules

    struct RunView {
        address player;
        Status status;
        uint8 mode;
        bool shield;
        uint8 pendingPad;
        uint8 opened;
        uint8 risked;
        uint8 shards;
        uint64 lastMove;
        uint128 openedMask;
        uint128 knownWatchers;
        uint128 sanctMask;
        uint128 shardMask;
        uint256 counts0;
        uint256 counts1;
        bytes32 marshHandle;
        bytes32 stakeHandle;
        bytes32 pendingHandle;
        bool marshPublished;
        uint128 marshClear;
        uint64 stakeClear;
    }

    function getRun(uint256 runId) external view returns (RunView memory v) {
        Run storage r = _runs[runId];
        v.player = r.player;
        v.status = r.status;
        v.mode = r.mode;
        v.shield = r.shield;
        v.pendingPad = r.pendingPad;
        v.opened = r.opened;
        v.risked = r.risked;
        v.lastMove = r.lastMove;
        v.shards = r.shards;
        v.openedMask = r.openedMask;
        v.knownWatchers = r.knownWatchers;
        v.sanctMask = r.sanctMask;
        v.shardMask = r.shardMask;
        v.counts0 = r.counts0;
        v.counts1 = r.counts1;
        v.marshHandle = FHE.toBytes32(r.marsh);
        v.stakeHandle = FHE.toBytes32(r.stake);
        v.pendingHandle = FHE.toBytes32(r.pending);
        v.marshPublished = r.marshPublished;
        v.marshClear = r.marshClear;
        v.stakeClear = r.stakeClear;
    }

    /// @notice The number shown on an opened pad.
    function shownCount(uint256 runId, uint8 pad) public view returns (uint8) {
        Run storage r = _runs[runId];
        return uint8(((pad < 64 ? r.counts0 >> (3 * uint256(pad)) : r.counts1 >> (3 * uint256(pad - 64)))) & 7);
    }

    /// @notice A pad can be hopped when it exists, is new, and touches the shore row or a pad already opened.
    function canHop(uint256 runId, uint8 pad) public view returns (bool) {
        Run storage r = _runs[runId];
        if (pad >= 128) return false;
        uint128 bit = uint128(1) << pad;
        Geometry memory g = geometry[r.mode];
        if (g.board & bit == 0) return false;
        if ((r.openedMask | r.knownWatchers) & bit != 0) return false;
        if (g.shore & bit != 0) return true;
        return neighbors(r.mode, pad) & r.openedMask != 0;
    }

    /// @notice Banking pays for risk taken: only opened pads that could have held a Watcher count. The shore row,
    ///         the goal pads, sanctuaries and key shards are free and add nothing.
    function bankMultiplier(uint8 m, uint8 risked) public pure returns (uint16) {
        Mode memory md = mode(m);
        uint256 x = 100 + uint256(md.bankStep) * risked;
        return x > md.bankCap ? md.bankCap : uint16(x);
    }

    /// @notice What FROG Mark 1 pays: half the marsh's multiplier with no key shard, all of it with every shard.
    function goalMultiplier(uint8 m, uint8 shards) public pure returns (uint16) {
        Mode memory md = mode(m);
        if (shards > md.shards) shards = md.shards;
        return uint16((uint256(md.goalMult) * (md.shards + shards)) / (2 * uint256(md.shards)));
    }

    /// @notice Bitmask of the pads touching `pad` in marsh `m`.
    function neighbors(uint8 m, uint8 pad) public pure returns (uint128 mask) {
        Mode memory md = mode(m);
        int8 row = int8(pad / md.cols);
        int8 col = int8(pad % md.cols);
        int8 shift = row % 2 == 1 ? int8(0) : int8(-1);
        mask |= _bit(md, row, col - 1) | _bit(md, row, col + 1);
        mask |= _bit(md, row - 1, col + shift) | _bit(md, row - 1, col + shift + 1);
        mask |= _bit(md, row + 1, col + shift) | _bit(md, row + 1, col + shift + 1);
    }

    // ---------------------------------------------------------------- internals

    /// @dev The bit of pad (row, col), or 0 when that pad does not exist. Odd rows hold one pad less.
    function _bit(Mode memory md, int8 row, int8 col) private pure returns (uint128) {
        if (row < 0 || col < 0 || row >= int8(md.rows)) return 0;
        if (col >= int8(md.cols) - (row % 2 == 1 ? int8(1) : int8(0))) return 0;
        return uint128(1) << (uint8(row) * md.cols + uint8(col));
    }

    function _popcount(uint128 x) private pure returns (uint8 n) {
        while (x != 0) {
            x &= x - 1;
            n++;
        }
    }

    /// @dev Where the sanctuaries and key shards sit. Public by design, so plain block randomness is enough here:
    ///      the secret part of a marsh is the Watcher mask, drawn with encrypted randomness.
    function _layout(
        Mode memory md,
        Geometry memory g,
        uint256 runId,
        address player
    ) private view returns (uint128 sanct, uint128 shard) {
        uint256 seed = uint256(keccak256(abi.encode(block.prevrandao, runId, player)));
        uint256 pads = uint256(md.cols) * md.rows;
        uint8 need = md.sancts + md.shards;
        for (uint256 i = 0; i < 96 && need > 0; i++) {
            uint128 bit = uint128(1) << uint8(seed % pads);
            seed = uint256(keccak256(abi.encode(seed)));
            if (g.inner & bit == 0 || (sanct | shard) & bit != 0) continue;
            if (need > md.shards) sanct |= bit;
            else shard |= bit;
            need--;
        }
    }

    function _firstClaim(address player) private {
        claimed[player] = true;
        _setBalance(player, FHE.asEuint64(FAUCET_AMOUNT));
        _setScore(player, FHE.asEuint64(0));
        emit Claimed(player);
    }

    function _pay(Run storage r, uint16 multiplier) private {
        euint64 payout = FHE.div(FHE.mul(r.stake, uint64(multiplier)), 100);
        _setBalance(r.player, FHE.add(_balance[r.player], payout));
        // The season score counts profit, not turnover. A multiplier is never below 1.00, so this cannot underflow.
        _setScore(r.player, FHE.add(_score[r.player], FHE.sub(payout, r.stake)));
    }

    function _end(uint256 runId, Status status) private {
        Run storage r = _runs[runId];
        r.status = status;
        activeRun[r.player] = 0;

        // Runs and crossings are public at once. Mosquitos and Pond XP are settled in `publishMarsh`, when the
        // stake of this finished run is opened with its proof.
        Profile storage p = _profiles[r.player];
        p.runs += 1;
        if (status == Status.Arrived) {
            p.arrivals += 1;
        }
        FHE.makePubliclyDecryptable(r.marsh);
        FHE.makePubliclyDecryptable(r.stake); // the stake was secret while the run was played; the result is public
        emit Ended(runId, status, FHE.toBytes32(r.marsh));
    }

    function _setBalance(address player, euint64 value) private {
        _balance[player] = value;
        FHE.allowThis(value);
        FHE.allow(value, player);
    }

    function _setScore(address player, euint64 value) private {
        _score[player] = value;
        FHE.allowThis(value);
        FHE.allow(value, player);
        if (seasonClosed) FHE.makePubliclyDecryptable(value); // a run finished after the close stays visible
    }
}
