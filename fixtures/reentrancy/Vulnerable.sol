// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

contract TipJar {
    mapping(address => uint256) public credit;
    function put() external payable { credit[msg.sender] += msg.value; }
    function take() external {
        uint256 a = credit[msg.sender];
        require(a > 0, "empty");
        (bool ok, ) = msg.sender.call{value: a}("");
        require(ok, "send");
        credit[msg.sender] = 0;
    }
}

contract Scenario {
    TipJar public immutable jar;
    constructor() payable { jar = new TipJar(); jar.put{value: msg.value}(); }
    function target() external view returns (address) { return address(jar); }
}
