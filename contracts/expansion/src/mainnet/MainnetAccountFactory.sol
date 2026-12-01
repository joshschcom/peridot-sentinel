// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {UserMainnetPortfolioAccount} from "./UserMainnetPortfolioAccount.sol";

/// @notice Mainnet EIP-1167 deterministic clone factory deploying independently owned
/// UserMainnetPortfolioAccount instances on X Layer (196).
/// @dev Reuses an immutable UserMainnetPortfolioAccount implementation pinned to all 6 already-live
/// mainnet adapters and TapeOut CPU #410 policies (#4, #5, #6) with zero new NAND and zero upgradeability.
/// Includes a capped-beta rollout guard (`betaAllowlistEnabled`, `maxAccounts`) controlled by `admin`.
/// Admin has ZERO authority over any created user account, its funds, its grants, or owner recovery.
contract MainnetAccountFactory {
    address public constant LOCKED_IMPL_OWNER = address(0x000000000000000000000000000000000000dEaD);

    address public immutable admin;
    UserMainnetPortfolioAccount public immutable implementation;
    bytes32 public immutable implementationCodeHash;

    bool public betaAllowlistEnabled;
    uint256 public maxAccounts;
    uint256 public accountCount;

    mapping(address user => bool allowed) public isBetaParticipant;
    mapping(address user => address account) public accountOf;

    error UnsupportedChain(uint256 chainId);
    error InvalidConfiguration();
    error AdminOnly();
    error BetaAccessRequired();
    error BetaCapReached();
    error AccountAlreadyExists(address existing);

    event BetaParticipantSet(address indexed user, bool allowed);
    event MaxAccountsSet(uint256 maxAccounts);
    event PublicCreationOpened();
    event AccountCreated(address indexed owner, address indexed account, uint256 indexed index);

    modifier onlyAdmin() {
        if (msg.sender != admin) revert AdminOnly();
        _;
    }

    constructor(address admin_, UserMainnetPortfolioAccount implementation_, uint256 initialMaxAccounts_) {
        if (block.chainid != 196 && block.chainid != 31337) {
            revert UnsupportedChain(block.chainid);
        }
        if (
            admin_ == address(0) || address(implementation_).code.length == 0
                || implementation_.owner() != LOCKED_IMPL_OWNER || initialMaxAccounts_ == 0
        ) {
            revert InvalidConfiguration();
        }
        admin = admin_;
        implementation = implementation_;
        implementationCodeHash = address(implementation_).codehash;
        betaAllowlistEnabled = true;
        maxAccounts = initialMaxAccounts_;
    }

    function predictAccount(address user) external view returns (address) {
        return Clones.predictDeterministicAddress(
            address(implementation), bytes32(uint256(uint160(user))), address(this)
        );
    }

    function setBetaParticipant(address user, bool allowed) external onlyAdmin {
        if (user == address(0)) revert InvalidConfiguration();
        isBetaParticipant[user] = allowed;
        emit BetaParticipantSet(user, allowed);
    }

    function setMaxAccounts(uint256 maxAccounts_) external onlyAdmin {
        if (maxAccounts_ < accountCount) revert InvalidConfiguration();
        maxAccounts = maxAccounts_;
        emit MaxAccountsSet(maxAccounts_);
    }

    function openPublicCreation() external onlyAdmin {
        betaAllowlistEnabled = false;
        emit PublicCreationOpened();
    }

    function createAccount() external returns (address account) {
        address existing = accountOf[msg.sender];
        if (existing != address(0)) revert AccountAlreadyExists(existing);
        if (betaAllowlistEnabled && !isBetaParticipant[msg.sender]) revert BetaAccessRequired();
        if (accountCount >= maxAccounts) revert BetaCapReached();

        account = Clones.cloneDeterministic(address(implementation), bytes32(uint256(uint160(msg.sender))));
        UserMainnetPortfolioAccount(account).initialize(msg.sender);
        accountOf[msg.sender] = account;
        uint256 idx = ++accountCount;
        emit AccountCreated(msg.sender, account, idx);
    }
}
