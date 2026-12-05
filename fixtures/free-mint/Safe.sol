// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;
import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract Points is ERC20 {
    address public minter;
    constructor() ERC20("Points", "PTS") { minter = msg.sender; _mint(msg.sender, 1_000_000 ether); }
    function mint(address to, uint256 amount) external { require(msg.sender == minter, "minter"); _mint(to, amount); }
}

contract Scenario {
    Points public immutable p;
    constructor() payable { p = new Points(); }
    function target() external view returns (address) { return address(p); }
}
