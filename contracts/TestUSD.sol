// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title TestUSD — minimal self-contained ERC-20 test token for BTC Vault Guardian.
/// @notice No external dependencies (Tachi Signet has no native BTC support, so
///         the vault holds this ERC-20 instead). 18 decimals, initial supply
///         minted to the deployer, who then funds the GuardedVault.
contract TestUSD {
    string public name = "TestUSD";
    string public symbol = "TestUSD";
    uint8 public decimals = 18;

    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    constructor(uint256 initialSupply) {
        totalSupply = initialSupply;
        balanceOf[msg.sender] = initialSupply;
        emit Transfer(address(0), msg.sender, initialSupply);
    }

    function transfer(address to, uint256 value) external returns (bool) {
        require(balanceOf[msg.sender] >= value, "TestUSD: insufficient balance");
        balanceOf[msg.sender] -= value;
        balanceOf[to] += value;
        emit Transfer(msg.sender, to, value);
        return true;
    }

    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        require(balanceOf[from] >= value, "TestUSD: insufficient balance");
        require(allowance[from][msg.sender] >= value, "TestUSD: insufficient allowance");
        allowance[from][msg.sender] -= value;
        balanceOf[from] -= value;
        balanceOf[to] += value;
        emit Transfer(from, to, value);
        return true;
    }
}
