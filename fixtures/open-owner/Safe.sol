// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

contract Treasury {
    address public owner;
    constructor() { owner = msg.sender; }
    function setOwner(address o) external { require(msg.sender == owner, "owner"); owner = o; }
    function sweep(address to) external { require(msg.sender == owner, "owner"); payable(to).transfer(address(this).balance); }
    receive() external payable {}
}

contract Scenario {
    Treasury public immutable t;
    constructor() payable { t = new Treasury(); payable(address(t)).transfer(msg.value); }
    function target() external view returns (address) { return address(t); }
}
