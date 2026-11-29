// SPDX-License-Identifier: MIT
pragma solidity 0.8.20;

interface IPriceFeed {
    function latestAnswer() external view returns (int256);
    function latestRoundData()
        external
        view
        returns (
            uint80 roundId,
            int256 answer,
            uint256 startedAt,
            uint256 updatedAt,
            uint80 answeredInRound
        );
}

/// @notice Intentionally dishonest oracle consumer for the Whitehack lab.
/// Uses deprecated `latestAnswer()` without freshness validation so a stale
/// or halted oracle price is treated as live collateral value.
contract StaleOracleVault {
    IPriceFeed public immutable feed;
    uint256 public immutable maxAge;
    mapping(address => uint256) public debt;

    constructor(address _feed, uint256 _maxAge) {
        feed = IPriceFeed(_feed);
        maxAge = _maxAge;
    }

    function borrow(uint256 collateralUnits) external returns (uint256 minted) {
        int256 price = feed.latestAnswer();
        require(price > 0, "Invalid price");
        minted = (collateralUnits * uint256(price)) / 1e8;
        debt[msg.sender] += minted;
    }
}
