// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

// A debug helper that credits shares was left public: shares can exceed the ETH behind them.
contract Pool {
    address public immutable admin = msg.sender;
    mapping(address => uint256) public shares;
    uint256 public totalShares;
    function totalAssets() external view returns (uint256) { return address(this).balance; }
    function deposit() external payable { shares[msg.sender] += msg.value; totalShares += msg.value; }
    function credit(address to, uint256 s) external { require(msg.sender == admin, "admin"); shares[to] += s; totalShares += s; }
    function redeem(uint256 s) external { shares[msg.sender] -= s; totalShares -= s; payable(msg.sender).transfer(s); }
}

contract Scenario {
    Pool public immutable pool;
    constructor() payable { pool = new Pool(); pool.deposit{value: msg.value}(); }
    function target() external view returns (address) { return address(pool); }
}
