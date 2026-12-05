// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import "@openzeppelin/contracts/access/Ownable2Step.sol";

/// @title BountyEscrow
/// @notice Holds one USDG bounty per sealed task. The payee is fixed when the requester locks. The only way the
/// money reaches the payee is an EIP-712 "condition-true" verdict signed by the arbiter key, committing to the
/// same terms hash the requester locked. If no such verdict arrives, the requester can take the bounty back
/// after the deadline plus a grace period. Anyone may submit a valid verdict or a due refund.
contract BountyEscrow is EIP712, Ownable2Step {
    using SafeERC20 for IERC20;

    enum State { None, Locked, Released, Refunded }

    struct Deal {
        address payer;
        uint40 expiry;
        State state;
        address payee;
        uint96 amount;
        bytes32 terms;
    }

    bytes32 public constant VERDICT_TYPEHASH =
        keccak256("Verdict(bytes32 deal,uint32 attempt,bytes32 terms,address payee,uint8 outcome,bytes32 exploit)");
    uint8 public constant CONDITION_TRUE = 1;
    uint256 public constant GRACE = 1 days;
    uint256 public constant MIN_DURATION = 1 hours;
    uint256 public constant MAX_DURATION = 60 days;
    uint16 public constant MAX_FEE_BPS = 300;

    IERC20 public immutable usdg;
    address public arbiter;
    address public treasury;
    uint16 public feeBps;
    uint96 public maxBounty;

    mapping(bytes32 => Deal) public deals;

    event Locked(bytes32 indexed id, address indexed payer, address indexed payee, uint96 amount, uint256 fee, uint40 expiry, bytes32 terms);
    event Released(bytes32 indexed id, address indexed payee, uint96 amount, uint32 attempt, bytes32 exploit);
    event Refunded(bytes32 indexed id, address indexed payer, uint96 amount);
    event ArbiterChanged(address previous, address next);
    event Settings(address treasury, uint16 feeBps, uint96 maxBounty);

    error BadState();
    error BadInput();
    error NotYet();
    error BadVerdict();

    constructor(IERC20 usdg_, address arbiter_, address treasury_, uint16 feeBps_, uint96 maxBounty_, address owner_)
        EIP712("Bounty Escrow Arbiter", "1")
        Ownable(owner_)
    {
        if (address(usdg_) == address(0) || arbiter_ == address(0) || treasury_ == address(0) || feeBps_ > MAX_FEE_BPS) revert BadInput();
        usdg = usdg_;
        arbiter = arbiter_;
        treasury = treasury_;
        feeBps = feeBps_;
        maxBounty = maxBounty_;
        emit ArbiterChanged(address(0), arbiter_);
        emit Settings(treasury_, feeBps_, maxBounty_);
    }

    /// @notice Lock `amount` USDG for `payee`. The fee (feeBps of the amount) goes to the treasury on top.
    function lock(bytes32 id, address payee, uint96 amount, uint40 expiry, bytes32 terms) external {
        if (deals[id].state != State.None) revert BadState();
        if (payee == address(0) || amount == 0 || amount > maxBounty || terms == bytes32(0)) revert BadInput();
        if (expiry < block.timestamp + MIN_DURATION || expiry > block.timestamp + MAX_DURATION) revert BadInput();
        uint256 fee = (uint256(amount) * feeBps) / 10_000;
        deals[id] = Deal({ payer: msg.sender, expiry: expiry, state: State.Locked, payee: payee, amount: amount, terms: terms });
        usdg.safeTransferFrom(msg.sender, address(this), amount);
        if (fee > 0) usdg.safeTransferFrom(msg.sender, treasury, fee);
        emit Locked(id, msg.sender, payee, amount, fee, expiry, terms);
    }

    /// @notice Pay the payee on the arbiter's signed condition-true verdict. Works until the deal is refunded.
    function release(bytes32 id, uint32 attempt, bytes32 exploit, bytes calldata signature) external {
        Deal storage d = deals[id];
        if (d.state != State.Locked) revert BadState();
        bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(VERDICT_TYPEHASH, id, attempt, d.terms, d.payee, CONDITION_TRUE, exploit)));
        if (ECDSA.recover(digest, signature) != arbiter) revert BadVerdict();
        d.state = State.Released;
        usdg.safeTransfer(d.payee, d.amount);
        emit Released(id, d.payee, d.amount, attempt, exploit);
    }

    /// @notice Return the bounty to the payer once the deadline and the grace period have passed.
    function refund(bytes32 id) external {
        Deal storage d = deals[id];
        if (d.state != State.Locked) revert BadState();
        if (block.timestamp <= uint256(d.expiry) + GRACE) revert NotYet();
        d.state = State.Refunded;
        usdg.safeTransfer(d.payer, d.amount);
        emit Refunded(id, d.payer, d.amount);
    }

    function verdictDigest(bytes32 id, uint32 attempt, bytes32 terms, address payee, bytes32 exploit) external view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(VERDICT_TYPEHASH, id, attempt, terms, payee, CONDITION_TRUE, exploit)));
    }

    function setArbiter(address next) external onlyOwner {
        if (next == address(0)) revert BadInput();
        emit ArbiterChanged(arbiter, next);
        arbiter = next;
    }

    function setSettings(address treasury_, uint16 feeBps_, uint96 maxBounty_) external onlyOwner {
        if (treasury_ == address(0) || feeBps_ > MAX_FEE_BPS) revert BadInput();
        treasury = treasury_;
        feeBps = feeBps_;
        maxBounty = maxBounty_;
        emit Settings(treasury_, feeBps_, maxBounty_);
    }
}
