// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title GuardedVault — on-chain guardrails for an AI agent's vault moves.
/// @notice The agent can only PROPOSE a transfer. This contract decides.
///         Rule violations do NOT revert and do NOT move funds: the call
///         emits Rejected with a reason code and returns false, so the
///         transaction still lands on-chain with status 1 and the rejection
///         is visible on the explorer (Tachi's recommended "rejected" demo
///         shape — a bare revert leaves no event record).
///         Only a call from an address other than the agent reverts.
interface IERC20 {
    function transfer(address to, uint256 value) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

contract GuardedVault {
    IERC20 public immutable token;
    address public owner;
    address public agent;

    /// @notice Max fraction of the vault balance movable in a single call,
    ///         in basis points. Default 1000 = 10%.
    uint256 public maxBps = 1000;

    mapping(address => bool) public whitelisted;

    event Executed(address indexed agent, address indexed to, uint256 amount, bytes32 reasonHash);
    event Rejected(address indexed agent, address indexed to, uint256 amount, uint8 reasonCode, bytes32 reasonHash);

    // Rejection reason codes
    uint8 public constant REASON_ZERO_AMOUNT = 1;
    uint8 public constant REASON_NOT_WHITELISTED = 2;
    uint8 public constant REASON_OVER_SINGLE_CAP = 3;
    uint8 public constant REASON_INSUFFICIENT_BALANCE = 4;

    modifier onlyOwner() {
        require(msg.sender == owner, "GuardedVault: not owner");
        _;
    }

    modifier onlyAgent() {
        require(msg.sender == agent, "GuardedVault: not agent");
        _;
    }

    constructor(address _token, address _agent) {
        require(_token != address(0), "GuardedVault: token is zero address");
        require(_agent != address(0), "GuardedVault: agent is zero address");
        token = IERC20(_token);
        agent = _agent;
        owner = msg.sender;
    }

    // ---- owner rules ---------------------------------------------------
    function setAgent(address _agent) external onlyOwner {
        require(_agent != address(0), "GuardedVault: agent is zero address");
        agent = _agent;
    }

    function setMaxBps(uint256 _maxBps) external onlyOwner {
        require(_maxBps <= 10000, "GuardedVault: maxBps over 10000");
        maxBps = _maxBps;
    }

    function setWhitelisted(address _to, bool _allowed) external onlyOwner {
        whitelisted[_to] = _allowed;
    }

    // ---- agent execution ----------------------------------------------
    /// @notice Agent proposes a transfer. Returns true on success, false on
    ///         rule rejection (emits Rejected, moves nothing). Reverts only
    ///         when called by a non-agent address.
    function execute(address to, uint256 amount, bytes32 reasonHash) external onlyAgent returns (bool) {
        // Checks in order; every failure path emits Rejected and returns false.
        if (amount == 0) {
            emit Rejected(msg.sender, to, amount, REASON_ZERO_AMOUNT, reasonHash);
            return false;
        }
        if (!whitelisted[to]) {
            emit Rejected(msg.sender, to, amount, REASON_NOT_WHITELISTED, reasonHash);
            return false;
        }
        uint256 balance = token.balanceOf(address(this));
        if (amount * 10000 > balance * maxBps) {
            emit Rejected(msg.sender, to, amount, REASON_OVER_SINGLE_CAP, reasonHash);
            return false;
        }
        if (amount > balance) {
            emit Rejected(msg.sender, to, amount, REASON_INSUFFICIENT_BALANCE, reasonHash);
            return false;
        }
        require(token.transfer(to, amount), "GuardedVault: token transfer failed");
        emit Executed(msg.sender, to, amount, reasonHash);
        return true;
    }

    // ---- views ---------------------------------------------------------
    function vaultBalance() external view returns (uint256) {
        return token.balanceOf(address(this));
    }

    function isWhitelisted(address _to) external view returns (bool) {
        return whitelisted[_to];
    }

    function rules() external view returns (uint256 _maxBps, address _agent) {
        return (maxBps, agent);
    }
}
