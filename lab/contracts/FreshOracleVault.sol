// SPDX-License-Identifier: MIT
pragma solidity 0.8.20;

import "./StaleOracleVault.sol";

/// @notice Honest oracle consumer for the Whitehack lab.
/// Validates answer positivity, round completeness, and timestamp freshness
/// before accepting any price as live collateral value.
contract FreshOracleVault {
    IPriceFeed public immutable feed;
    uint256 public immutable maxAge;
    mapping(address => uint256) public debt;

    error InvalidPrice();
    error StalePrice(uint256 updatedAt, uint256 nowTs, uint256 maxAge);
    error IncompleteRound(uint80 roundId, uint80 answeredInRound);

    constructor(address _feed, uint256 _maxAge) {
        feed = IPriceFeed(_feed);
        maxAge = _maxAge;
    }

    function borrow(uint256 collateralUnits) external returns (uint256 minted) {
        (
            uint80 roundId,
            int256 answer,
            ,
            uint256 updatedAt,
            uint80 answeredInRound
        ) = feed.latestRoundData();
        if (answer <= 0) revert InvalidPrice();
        if (answeredInRound < roundId) revert IncompleteRound(roundId, answeredInRound);
        if (updatedAt == 0 || updatedAt > block.timestamp) {
            revert StalePrice(updatedAt, block.timestamp, maxAge);
        }
        if (block.timestamp - updatedAt > maxAge) {
            revert StalePrice(updatedAt, block.timestamp, maxAge);
        }
        minted = (collateralUnits * uint256(answer)) / 1e8;
        debt[msg.sender] += minted;
    }
}
